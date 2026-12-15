package main

// Workspace file transfer served by the session gateway itself (roadmap item
// *Replace the archived file-browser companion in the web deployment*):
// authenticated (the ServeHTTP gate has already run), CSRF-protected on
// upload, confined to KKSS_PROJECT_ROOT with symlinks resolved inside it,
// size-capped on upload, and no command execution of any kind. This replaces
// the per-session File Browser companion container, which shared the same
// workspace volume at /srv.

import (
	"errors"
	"fmt"
	"html/template"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

var (
	errFilesEscape   = errors.New("path escapes the workspace root")
	errFilesNotExist = errors.New("path does not exist")
)

// confine resolves rel (URL-style, leading "/" optional) inside root. The
// cleaned path must stay under the symlink-resolved root, mirroring the
// project archive's traversal guard: "../" collapses away at the root, and a
// symlink (in the target or its existing parent chain) that resolves outside
// the root is refused. mustExist=false resolves the parent instead (upload
// targets that do not exist yet).
func confine(root, rel string, mustExist bool) (string, error) {
	clean := path.Clean("/" + strings.TrimPrefix(rel, "/"))
	resolvedRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", errFilesNotExist
	}
	target := filepath.Join(resolvedRoot, clean)
	check := target
	if !mustExist {
		check = filepath.Dir(target)
	}
	resolved, err := filepath.EvalSymlinks(check)
	if err != nil {
		return "", errFilesNotExist
	}
	if resolved != resolvedRoot && !strings.HasPrefix(resolved, resolvedRoot+string(os.PathSeparator)) {
		return "", errFilesEscape
	}
	if !mustExist {
		// Resolve the deepest existing ancestor and re-join the missing
		// tail (clean segments only — path.Clean above removed any ".."),
		// so a symlinked intermediate directory cannot smuggle the write
		// out through a path that does not exist yet.
		existing := target
		var tail []string
		for {
			resolvedExisting, err := filepath.EvalSymlinks(existing)
			if err == nil {
				if resolvedExisting != resolvedRoot && !strings.HasPrefix(resolvedExisting, resolvedRoot+string(os.PathSeparator)) {
					return "", errFilesEscape
				}
				joined := resolvedExisting
				for _, part := range tail {
					joined = filepath.Join(joined, part)
				}
				return joined, nil
			}
			parent := filepath.Dir(existing)
			if parent == existing {
				return "", errFilesEscape
			}
			tail = append([]string{filepath.Base(existing)}, tail...)
			existing = parent
		}
	}
	return resolved, nil
}

type fileEntry struct {
	Name    string
	IsDir   bool
	Size    int64
	ModTime time.Time
	Href    string
}

var filesPage = template.Must(template.New("files").Parse(`<!doctype html>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>KKSS files</title>
<style>body{margin:0;background:#20242b;color:white;font:16px system-ui}main{max-width:56em;margin:2em auto;padding:0 1em}nav{height:40px;display:flex;gap:20px;align-items:center;padding:0 12px}a{color:#9ecbff}table{border-collapse:collapse;width:100%}td,th{padding:.35em .6em;text-align:left;border-bottom:1px solid #39404d}.sz,.tm{text-align:right;white-space:nowrap}button,input{font:inherit}</style>
<nav><strong>KKSS</strong><a href="{{.Base}}/">Desktop</a><span>Files{{if .Dir}} / {{.Dir}}{{end}}</span></nav>
<main>
<h1>Workspace files{{if .Dir}} — {{.Dir}}{{end}}</h1>
{{if .Parent}}<p><a href="{{.Parent}}">↥ Up one level</a></p>{{end}}
<table><tr><th>Name</th><th class="sz">Size</th><th class="tm">Modified</th></tr>
{{range .Entries}}<tr><td><a href="{{.Href}}">{{.Name}}{{if .IsDir}}/{{end}}</a></td><td class="sz">{{if .IsDir}}—{{else}}{{.Size}}{{end}}</td><td class="tm">{{.ModTime.Format "2006-01-02 15:04"}}</td></tr>
{{end}}</table>
{{if .Truncated}}<p>…and more (listing capped).</p>{{end}}
<h2>Upload</h2>
<form id="up" method="post" enctype="multipart/form-data" action="{{.Base}}/files/upload">
<input type="file" name="file" required>
<input type="hidden" name="dir" value="{{.Dir}}">
<button type="submit">Upload</button>
</form>
<p id="up-error" role="alert"></p>
<p>Uploads land in this folder and replace a same-named file. Downloads are attachments.</p>
</main>
<script>
const base={{printf "%q" .Base}};
document.querySelector('#up').addEventListener('submit', async (e) => {
  e.preventDefault();
  const session = await fetch(base + '/api/session').then(r => r.json());
  const res = await fetch(base + '/files/upload', { method: 'POST', headers: { 'X-CSRF-Token': session.csrf }, body: new FormData(e.target) });
  if (res.ok) location.reload();
  else document.querySelector('#up-error').textContent = 'Upload failed (' + res.status + ')';
});
</script>`))

const filesListCap = 5000

func (g *gateway) serveFiles(w http.ResponseWriter, r *http.Request, p string) {
	root := g.filesRoot
	rel := strings.TrimPrefix(p, "/files/")
	if p == "/files/upload" {
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		g.filesUpload(w, r, root)
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	abs, err := confine(root, rel, true)
	if errors.Is(err, errFilesEscape) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	info, err := os.Stat(abs)
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	if !info.IsDir() {
		g.filesDownload(w, r, abs, info)
		return
	}
	g.filesList(w, r, abs, rel)
}

func (g *gateway) filesDownload(w http.ResponseWriter, r *http.Request, abs string, info os.FileInfo) {
	f, err := os.Open(abs)
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+url.PathEscape(info.Name()))
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

func (g *gateway) filesList(w http.ResponseWriter, r *http.Request, abs, rel string) {
	entries, err := os.ReadDir(abs)
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir() != entries[j].IsDir() {
			return entries[i].IsDir()
		}
		return strings.ToLower(entries[i].Name()) < strings.ToLower(entries[j].Name())
	})
	truncated := len(entries) > filesListCap
	if truncated {
		entries = entries[:filesListCap]
	}
	cleanRel := path.Clean("/" + rel)
	hrefBase := g.base + "/files"
	list := make([]fileEntry, 0, len(entries))
	for _, e := range entries {
		info, err := e.Info()
		if err != nil {
			continue
		}
		href := hrefBase + escapeRel(path.Join(cleanRel, e.Name()))
		if e.IsDir() {
			href += "/"
		}
		list = append(list, fileEntry{Name: e.Name(), IsDir: e.IsDir(), Size: info.Size(), ModTime: info.ModTime(), Href: href})
	}
	parent := ""
	if cleanRel != "/" {
		parent = hrefBase + escapeRel(path.Dir(cleanRel))
	}
	dirLabel := strings.TrimPrefix(cleanRel, "/")
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	err = filesPage.Execute(w, map[string]any{
		"Base": g.base, "Dir": dirLabel, "Parent": parent, "Entries": list, "Truncated": truncated,
	})
	if err != nil {
		http.Error(w, "List unavailable", http.StatusInternalServerError)
	}
}

// escapeRel percent-escapes each path segment for use in an href.
func escapeRel(p string) string {
	if p == "/" || p == "." {
		return "/"
	}
	parts := strings.Split(strings.Trim(p, "/"), "/")
	for i, part := range parts {
		parts[i] = url.PathEscape(part)
	}
	return "/" + strings.Join(parts, "/")
}

func (g *gateway) filesUpload(w http.ResponseWriter, r *http.Request, root string) {
	// Cap the whole request (file + multipart overhead slack). The per-file
	// copy below re-enforces the same bound so a lying header cannot pass.
	r.Body = http.MaxBytesReader(w, r.Body, g.filesMaxUpload+(1<<20))
	if err := r.ParseMultipartForm(32 << 20); err != nil {
		var tooLarge *http.MaxBytesError
		if errors.As(err, &tooLarge) {
			http.Error(w, "Upload exceeds the size cap", http.StatusRequestEntityTooLarge)
		} else {
			http.Error(w, "Upload rejected", http.StatusBadRequest)
		}
		return
	}
	dirValue := r.FormValue("dir")
	dirAbs, err := confine(root, dirValue, true)
	if errors.Is(err, errFilesEscape) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	if err != nil {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	if info, err := os.Stat(dirAbs); err != nil || !info.IsDir() {
		http.Error(w, "Not found", http.StatusNotFound)
		return
	}
	src, header, err := r.FormFile("file")
	if err != nil {
		http.Error(w, "Upload rejected", http.StatusBadRequest)
		return
	}
	defer src.Close()
	name := path.Base(strings.ReplaceAll(header.Filename, "\\", "/"))
	if name == "" || name == "." || name == ".." || strings.ContainsRune(name, 0) {
		http.Error(w, "Upload rejected", http.StatusBadRequest)
		return
	}
	target, err := confine(root, path.Join(strings.TrimPrefix(path.Clean("/"+dirValue), "/"), name), false)
	if err != nil {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}
	tmp, err := os.CreateTemp(filepath.Dir(target), ".kkss-upload-*")
	if err != nil {
		http.Error(w, "Upload failed", http.StatusInternalServerError)
		return
	}
	tmpName := tmp.Name()
	defer os.Remove(tmpName)
	written, err := io.Copy(tmp, io.LimitReader(src, g.filesMaxUpload+1))
	if err == nil && written > g.filesMaxUpload {
		err = fmt.Errorf("upload exceeds the size cap")
	}
	if err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		http.Error(w, "Upload failed", http.StatusRequestEntityTooLarge)
		return
	}
	if err := os.Rename(tmpName, target); err != nil {
		http.Error(w, "Upload failed", http.StatusInternalServerError)
		return
	}
	// 303 back to the folder listing (also the no-JS fallback; the page's
	// fetch follows it and reloads).
	dirLabel := strings.TrimPrefix(path.Clean("/"+dirValue), "/")
	dest := g.base + "/files/" + escapeRel(dirLabel)
	if dirLabel == "." || dirLabel == "" {
		dest = g.base + "/files/"
	}
	http.Redirect(w, r, dest, http.StatusSeeOther)
}
