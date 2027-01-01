# Project Hub and team setup

Use **Hub** to start a simulation or exchange a versioned copy, **Team** to discuss it and **Git** to work on separate branches. Each person keeps an independent working folder. Only the room is shared. The built-in examples work offline without a KKSS account.

![Hub showing the channel velocity field and simulation starters](/screenshots/project-hub.png)

[View in dark mode](/screenshots/project-hub-dark.png)

## Start a simulation

1. Choose **File ▸ Open Folder…** and open a local folder. If you're starting from scratch, create an empty folder such as `Work/Sandbox`. Switch to CAD or Mesh and open **Project** in the toolbar. Hover over the right-hand icons for their names.
2. Select **Hub**. Click a thumbnail to compare the structural cantilever, heat conduction and channel flow examples. The colours show displacement, temperature and velocity from reference runs. Opening Hub never starts a solver.
3. Choose **Create project** for the example you want. Pick a parent such as `Work`, outside the open project and the shared room. KKSS creates a unique child such as `Work/fluid-a1b2c3`. The current folder stays open.
4. Use **File ▸ Open Folder…** on the new child, the one containing `.kkss/project.json`. Check the geometry, MDPA mesh and saved case in **Files** and the study on Home. The example includes solver inputs. Install the required Kratos applications separately.
5. On Home, choose **Check environment**. Check the manual Python runtime if you will run the case yourself. The assistant uses a separate runtime. Follow [Guided simulation work](./getting-started.md#guided-simulation-work) to review the inputs, run and inspect the outputs.

For a single component, press **/** to search, select a **Packages** card and inspect its views. **Add to project** writes a file to the current folder. The STL examples use millimetres by convention. For an MDPA choose 1–24 divisions per axis. The mesh contains Left and Right node groups and needs a case before solving. Existing files are protected against overwrite.

## Start from a FreeCAD analysis

A `.FCStd` file often holds more than a shape: an analysis with its supports, loads and materials. KKSS can turn that into a case. It reads what the author entered; it does not run FreeCAD and does not rebuild the modelling history.

1. Choose **New simulation**, then your own geometry, and pick the `.FCStd` file. The wizard proposes structural or thermal physics when the analysis points to one of them, and says which supports or loads it went by.
2. In Pre-Processing each support, load and contact is a Part on the faces FreeCAD put it on. Point at a Part's name to see the stated values.
3. Mesh the model and export the MDPA in metres with its handoff file, then open it in Post-Processing.
4. Choose the problemtype. Its **Preflight** card, under **Run**, offers each condition with its values and each material with the properties written in the file. If the file holds several analyses, choose one first. Then use **Apply all**, or **Review** to apply them one at a time.
5. Read the rows marked **Not carried over**. They name what KKSS cannot translate, such as a contact or a rigid body, and why. The study's checklist names those Parts until each has a condition. It does not stop you from running the case without them.

Results agree with FreeCAD's own solver. The solid beam of `FEMExample.FCStd`, which ships with FreeCAD, moves 87.95 to 88.35 mm on three meshes, and the file stores 87.94 mm.

The assistant reads the same set-up with `cad__inspect_fem_setup` and gets the same suggestions from `mesh__case_validate`.

## Connect two people

First decide who can read and write the room. One person creates a dedicated folder on an access-controlled network share or in a synced service such as OneDrive or Dropbox. Invite the other person through that service. Both people must have a writable directory visible in their operating system's file picker. Make the files available offline if the service uses placeholders.

| Person | Local project | Local path to the same shared room |
| --- | --- | --- |
| Alex | `C:\Work\channel` | `C:\Users\Alex\OneDrive\FlowTeam` |
| Sam | `~/Work/channel` | `/mnt/team/FlowTeam` |

The room paths can differ if both expose the same storage. Keep the two directories separate. Neither may contain the other. Avoid syncing a live working tree or a Git index across machines.

1. Both people open their own project folder. Sam can start with an empty sandbox to receive the first copy.
2. On each machine, select **Project ▸ Team ▸ Choose a shared chat folder** and pick the room. From Hub you can also choose **Team library ▸ Connect to Team**. The **Connection guide** opens this page.
3. Alex enters a **Display name**, writes a short test in **Message teammates** and chooses **Send to team**. Sam waits for the message, then replies. Check both directions before sharing a project.
4. Leave **Team** selected to see new messages. KKSS checks about every three seconds and shows the latest 60 by sender clock. Storage sync adds delay. **Refresh library** updates the package list separately.
5. **Leave room**, changing the project or quitting disconnects locally. Reconnect after opening a restored copy. Remove access in the storage provider to revoke permissions.

::: warning Room privacy
Messages are plain JSON files. Anyone with sufficient storage access can read, change or remove files and can use any display name. Disconnecting leaves the files in place. Keep secrets out of the room and agree on a retention policy. Verify a sender and package digest using a separate trusted channel.
:::

## Hand off a complete simulation

**Alex publishes a snapshot**

1. Save changes. A full snapshot requires at least one saved study. For loose files, first create a study on Home and attach the source and mesh. Keep referenced inputs inside the project and update attachments after external edits.
2. Open **Hub ▸ Team library**, check the displayed room path and set **Package version**, for example `1.0.0`. Use a new version for revised inputs.
3. Select **Include run history** if Sam needs completed run directories, logs and results. Finish active work first. Select **Choose extra inputs** for custom dependencies such as a load table or Python module. Choose individual project files when prompted.
4. Choose **Review current project**. Check every path, the studies, run count and size. Inspect the contents for credentials, private paths, proprietary data and scripts. Cancel and revise the inputs if needed.
5. Select **Publish reviewed project**. KKSS rebuilds the archive and checks it against the review. If files changed, repeat the review. Send Sam the version and confirm the full SHA-256 digest independently.

![Reviewing the files and run count before publication](/screenshots/project-review.png)

[View in dark mode](/screenshots/project-review-dark.png)

**Sam restores a separate working copy**

1. Open **Hub ▸ Team library ▸ Refresh library**. Find the name and version and compare the SHA-256 value. The version is a label. The digest identifies the exact archive and cannot establish the author's identity on its own.
2. Choose **Inspect project**. Check the studies, file list and run count. **Restore to new folder** checks the archive again. Choose a parent outside the room and current project. Restoration creates a fresh directory and leaves existing files alone.
3. Review the extracted scripts and settings before opening or running anything. **File ▸ What Can a Folder Run…** lists every file that can run code (assistant hooks and tool servers, project problemtypes, scripts, notebooks, build files and Git settings), what starts each one and which of them load something else. It lists what it found; it never says the folder is safe. **Import Project Archive…** shows the same list before it unpacks, and the assistant can read it with `app__project_runnable_content` (it cannot trust a folder). Choose **File ▸ Open Folder…** on the reported directory. Check the case, runtime and any paths specific to Alex's computer. Reconnect to Team and confirm the version received.

### What travels with a project

The archive carries study settings, referenced geometry, mesh and handoff files, supported sidecars, saved cases and project material presets. KKSS also looks in the project root for `ProjectParameters.json`, `*Materials.json`, `MainKratos*.py`, `mesh_case.mdpa`, `LICENSE`, `README.txt`, `recipe.json` and `verification.json`. Check the review list for anything a custom script loads indirectly. Extra inputs preserve relative paths.

Run history is optional. Every shared copy has an empty, paused queue. The original queue stays on the publisher's machine. Git history, room messages, installed runtimes and unrelated working files are outside the automatic selection. Linked files, external references and stale input revisions block publication. The Hub limits a project to 5,000 files and 128 MiB. For a large run, share the inputs and rerun locally.

For **one MDPA, STEP or STL file**, set the version and choose **Publish to team**. Selecting a file publishes it directly, up to 32 MiB. The recipient uses **Refresh library** and **Add to project**. Sidecars and studies stay behind.

## Develop together with Git

Use a private repository for ongoing edits. Give each collaborator access through the Git host. Install Git on PATH and configure each person's own SSH key or credential manager. Room membership grants no Git permissions. Only use Git in trusted repositories because hooks and filters can run code.

For a new project, open **Git** at the project root and initialize the repository. In **Terminal**, check the working directory and set a local identity if necessary. Replace the sample values with your own.

```sh
git config user.name "Alex Example"
git config user.email "alex@example.org"
git status
```

Save edits. Review `.gitignore` before staging. Keep inputs and the study definition, exclude credentials, machine-local files and bulky results. Use **Diff** on tracked changes, **Stage** the intended files and inspect everything staged. **Commit staged changes** includes the entire index. Create an empty repository on your Git host and connect it once, substituting its real URL.

```sh
git remote add origin git@example.org:team/channel.git
git push -u origin HEAD
```

Sam runs `git clone git@example.org:team/channel.git` from a separate parent directory and opens that clone in KKSS. For an existing shared repository both people can start with clones. A Hub snapshot has no common Git history with a clone.

1. In **Git**, use **Create and switch** to start a branch such as `inlet-study` from a committed revision. Save and close affected documents and stop active runs before changing branches.
2. Edit, review, stage and commit. Run `git push -u origin inlet-study` in the repository. Choose **Refresh Git**. Ahead and behind counts use local tracking references. Run `git fetch origin` then refresh to see newer remote commits.
3. **Draft team review** prepares a message with the branch and commit hash. Check the room, add the verification steps and choose **Send to team**. Drafting never pushes or sends anything.
4. The reviewer fetches and checks the hash with `git rev-parse origin/inlet-study`. Review the changes in the Git host's pull request or with `git diff HEAD...origin/inlet-study` from the target branch. Resolve conflicts and merge through the host or Git CLI.

## Work with the assistant and remote machines

Open **Settings ▸ LLM Assistant** to configure your provider and credentials. See [AI assistant](./getting-started.md#ai-assistant) for authentication and approvals. With **Team** visible, select **AI assistant** on the right. A tall window stacks both conversations. In a short window switch between them. Team messages stay separate from the assistant transcript. Check the destination before pasting project information.

Ask the assistant to list simulation starters (`app__hub_list`) or create one (`app__hub_install`). Review the proposed write. The assistant creates a fresh child inside the explicit project root. Open that child separately to use the study. Room publication and review remain manual.

**Session** shows the current provider, model, activity, MCP connections and local resources. Context occupancy reflects the last request. Cache usage reflects cumulative cached reads as a share of input. Cost and other statistics depend on provider reporting. Open Git to refresh the last observed branch.

For a remote workstation or cluster, follow [Remote Sessions over SSH](./remote-sessions.md). A Team connection shares messages and packages only. It grants no desktop control or permission to run commands on another person's machine.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Project controls unavailable | Open a local folder explicitly and enter CAD or Mesh mode. |
| No reply or package | Confirm the same test file is visible on both machines, check write permissions and sync status, then rejoin or refresh. |
| Checksum mismatch | Wait for sync to finish. If it persists, ask for a fresh publication and verify the digest again. |
| Missing study or stale input | Open the folder containing `.kkss/project.json`, save the study and reattach the current local files. |
| Git shows no tracking counts | Check `git branch -vv`, push with `-u` if needed, fetch and refresh. |
