package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func filesGateway(t *testing.T, root, maxUpload string) *gateway {
	t.Helper()
	t.Setenv("KKSS_PUBLIC_URL", "http://localhost:6080")
	t.Setenv("KKSS_AUTH_USERS", "ci:$2a$10$bEzSzT1YxBCO6YbLDlsEEu3xfDTB.ufafYDCmj.DAlCP6dC73T6MS")
	t.Setenv("KKSS_OIDC_ISSUER", "")
	t.Setenv("KKSS_IDLE_TIMEOUT", "0")
	t.Setenv("KKSS_PROJECT_ROOT", root)
	t.Setenv("KKSS_FILES_MAX_UPLOAD_BYTES", maxUpload)
	g, err := newGateway()
	if err != nil {
		t.Fatal(err)
	}
	return g
}

func filesLogin(t *testing.T, g *gateway) (*http.Cookie, string) {
	t.Helper()
	form := httptest.NewRequest(http.MethodPost, "http://localhost:6080/auth/login", strings.NewReader("username=ci&password=password"))
	form.Header.Set("Origin", "http://localhost:6080")
	form.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	logged := httptest.NewRecorder()
	g.ServeHTTP(logged, form)
	if logged.Code != http.StatusSeeOther || len(logged.Result().Cookies()) != 1 {
		t.Fatalf("login = %d", logged.Code)
	}
	cookie := logged.Result().Cookies()[0]
	req := httptest.NewRequest(http.MethodGet, "http://localhost:6080/api/session", nil)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	g.ServeHTTP(rec, req)
	var sess struct {
		CSRF string `json:"csrf"`
	}
	if err := json.NewDecoder(rec.Body).Decode(&sess); err != nil || sess.CSRF == "" {
		t.Fatalf("session decode: %v csrf=%q", err, sess.CSRF)
	}
	return cookie, sess.CSRF
}

func filesRequest(t *testing.T, g *gateway, cookie *http.Cookie, method, url string, body io.Reader) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, url, body)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	g.ServeHTTP(rec, req)
	return rec
}

func TestConfine(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("s"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(root, "escape")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("a.txt", filepath.Join(root, "inside-link")); err != nil {
		t.Fatal(err)
	}
	resolvedRoot, _ := filepath.EvalSymlinks(root)
	cases := []struct {
		rel       string
		mustExist bool
		wantErr   error
		wantIn    bool
	}{
		{"/a.txt", true, nil, true},
		{"/../outside.txt", true, errFilesNotExist, false}, // clamped to root, missing there
		{"/escape", true, errFilesEscape, false},
		{"/inside-link", true, nil, true},
		{"/missing.txt", true, errFilesNotExist, false},
		{"/new.txt", false, nil, true},
		{"/escape/new.txt", false, errFilesEscape, false},
	}
	for _, tc := range cases {
		got, err := confine(root, tc.rel, tc.mustExist)
		if tc.wantErr != nil {
			if !errors.Is(err, tc.wantErr) {
				t.Errorf("confine(%q, %v) err = %v, want %v", tc.rel, tc.mustExist, err, tc.wantErr)
			}
			continue
		}
		if err != nil {
			t.Errorf("confine(%q, %v) err = %v", tc.rel, tc.mustExist, err)
			continue
		}
		if tc.wantIn && got != resolvedRoot && !strings.HasPrefix(got, resolvedRoot+string(os.PathSeparator)) {
			t.Errorf("confine(%q) = %q, outside root %q", tc.rel, got, resolvedRoot)
		}
	}
}

func TestFilesListDownloadUpload(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "sub"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("shh"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(root, "escape")); err != nil {
		t.Fatal(err)
	}
	g := filesGateway(t, root, "1024")
	cookie, csrf := filesLogin(t, g)

	// Unauthenticated is refused before any file logic.
	if rec := filesRequest(t, g, nil, http.MethodGet, "http://localhost:6080/files/", nil); rec.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated /files/ = %d", rec.Code)
	}
	// Listing.
	rec := filesRequest(t, g, cookie, http.MethodGet, "http://localhost:6080/files/", nil)
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "a.txt") || !strings.Contains(rec.Body.String(), "sub/") {
		t.Fatalf("listing = %d body contains a.txt=%v", rec.Code, strings.Contains(rec.Body.String(), "a.txt"))
	}
	// Download carries the bytes and an attachment disposition.
	rec = filesRequest(t, g, cookie, http.MethodGet, "http://localhost:6080/files/a.txt", nil)
	if rec.Code != http.StatusOK || rec.Body.String() != "hello" {
		t.Fatalf("download = %d body=%q", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Header().Get("Content-Disposition"), "attachment") {
		t.Fatalf("download disposition = %q", rec.Header().Get("Content-Disposition"))
	}
	// Traversal and symlink escape never yield the outside file.
	rec = filesRequest(t, g, cookie, http.MethodGet, "http://localhost:6080/files/%2e%2e/secret.txt", nil)
	if rec.Code == http.StatusOK || strings.Contains(rec.Body.String(), "shh") {
		t.Fatalf("traversal = %d body=%q", rec.Code, rec.Body.String())
	}
	rec = filesRequest(t, g, cookie, http.MethodGet, "http://localhost:6080/files/escape", nil)
	if rec.Code != http.StatusForbidden {
		t.Fatalf("symlink escape = %d, want 403", rec.Code)
	}

	upload := func(filename, content, dir string, withCSRF bool) *httptest.ResponseRecorder {
		var buf bytes.Buffer
		mw := multipart.NewWriter(&buf)
		if dir != "" {
			_ = mw.WriteField("dir", dir)
		}
		fw, _ := mw.CreateFormFile("file", filename)
		_, _ = fw.Write([]byte(content))
		_ = mw.Close()
		req := httptest.NewRequest(http.MethodPost, "http://localhost:6080/files/upload", &buf)
		req.Header.Set("Content-Type", mw.FormDataContentType())
		req.Header.Set("Origin", "http://localhost:6080")
		if withCSRF {
			req.Header.Set("X-CSRF-Token", csrf)
		}
		req.AddCookie(cookie)
		rec := httptest.NewRecorder()
		g.ServeHTTP(rec, req)
		return rec
	}
	// CSRF is required now that the gateway serves files itself.
	if rec := upload("x.txt", "data", "", false); rec.Code != http.StatusForbidden {
		t.Fatalf("upload without CSRF = %d, want 403", rec.Code)
	}
	// Oversized upload is capped.
	if rec := upload("big.txt", strings.Repeat("x", 4096), "", true); rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("oversized upload = %d, want 413", rec.Code)
	}
	if _, err := os.Stat(filepath.Join(root, "big.txt")); !os.IsNotExist(err) {
		t.Fatalf("oversized file landed anyway")
	}
	// Traversal in the filename is sanitized to a base name inside the dir.
	rec = upload("../../evil.txt", "evil", "sub", true)
	if rec.Code != http.StatusSeeOther {
		t.Fatalf("upload = %d, want 303", rec.Code)
	}
	if _, err := os.Stat(filepath.Join(root, "sub", "evil.txt")); err != nil {
		t.Fatalf("sanitized upload missing: %v", err)
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(root), "evil.txt")); !os.IsNotExist(err) {
		t.Fatalf("traversal upload escaped the root")
	}
	// Missing root is a clean 404, not a crash.
	g2 := filesGateway(t, filepath.Join(root, "nope"), "1024")
	cookie2, _ := filesLogin(t, g2)
	if rec := filesRequest(t, g2, cookie2, http.MethodGet, "http://localhost:6080/files/", nil); rec.Code != http.StatusNotFound {
		t.Fatalf("missing root listing = %d, want 404", rec.Code)
	}
}
