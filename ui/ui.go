// Package ui is orgonization's viewer: a small web UI to render, navigate and edit the notes, and
// to see activity over time. It is deliberately independent of the headless file operations: it
// imports nothing from them and only reads and writes the notes directory, so either can run
// without the other.
package ui

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

//go:embed static
var staticFiles embed.FS

const (
	// DefaultPort is chosen to avoid the ports used by other apps in the ecosystem.
	DefaultPort = "8197"
	// maxEditBytes bounds what can be saved through the UI.
	maxEditBytes = 5 << 20
)

// editable lists the extensions the UI will list, read and write.
var editable = map[string]bool{".md": true, ".markdown": true, ".txt": true}

var dayRegex = regexp.MustCompile(`\d{4}-\d{2}-\d{2}`)

// Server serves the viewer for the notes under Root.
type Server struct {
	Root   string
	Logger *slog.Logger
}

// FileInfo describes one note file.
type FileInfo struct {
	Path    string `json:"path"`
	Size    int64  `json:"size"`
	ModTime string `json:"modTime"`
}

// Activity is one day of the over-time view.
type Activity struct {
	Date          string `json:"date"`
	FilesModified int    `json:"filesModified"`
	BytesModified int64  `json:"bytesModified"`
	// InputBytes is the size of the raw input file for that day (rotated, dated files).
	InputBytes int64 `json:"inputBytes"`
}

// Link is a relative link from one note to another existing note.
type Link struct {
	From string `json:"from"`
	To   string `json:"to"`
}

var linkRegex = regexp.MustCompile(`\[[^\]]*\]\(([^)\s]+)\)`)

// Links extracts the markdown links between the notes under root. Only links that resolve to an
// existing note are returned; external links and anchors are ignored.
func Links(root string) ([]Link, error) {
	files, err := ListFiles(root)
	if err != nil {
		return nil, err
	}
	exists := map[string]bool{}
	for _, f := range files {
		exists[f.Path] = true
	}
	links := []Link{}
	seen := map[Link]bool{}
	for _, f := range files {
		b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(f.Path)))
		if err != nil {
			continue
		}
		dir := path.Dir(f.Path)
		for _, m := range linkRegex.FindAllStringSubmatch(string(b), -1) {
			href := m[1]
			if i := strings.IndexByte(href, '#'); i >= 0 {
				href = href[:i]
			}
			if href == "" || strings.Contains(href, "://") || strings.HasPrefix(href, "mailto:") {
				continue
			}
			if u, err := url.PathUnescape(href); err == nil {
				href = u
			}
			var target string
			if strings.HasPrefix(href, "/") {
				target = path.Clean(strings.TrimPrefix(href, "/"))
			} else {
				target = path.Clean(path.Join(dir, href))
			}
			l := Link{From: f.Path, To: target}
			if target != f.Path && exists[target] && !seen[l] {
				seen[l] = true
				links = append(links, l)
			}
		}
	}
	return links, nil
}

func hidden(name string) bool { return strings.HasPrefix(name, ".") }

// ListFiles returns the editable files under root, skipping hidden directories and files.
func ListFiles(root string) ([]FileInfo, error) {
	files := []FileInfo{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if p != root && hidden(d.Name()) {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if d.IsDir() || !editable[strings.ToLower(filepath.Ext(d.Name()))] {
			return nil
		}
		info, err := d.Info()
		if err != nil || !info.Mode().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return nil
		}
		files = append(files, FileInfo{Path: filepath.ToSlash(rel), Size: info.Size(),
			ModTime: info.ModTime().Format(time.RFC3339Nano)})
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	return files, err
}

// ActivityByDay summarises the notes by the day they were modified, oldest first.
func ActivityByDay(root string) ([]Activity, error) {
	files, err := ListFiles(root)
	if err != nil {
		return nil, err
	}
	byDay := map[string]*Activity{}
	get := func(day string) *Activity {
		if a, ok := byDay[day]; ok {
			return a
		}
		a := &Activity{Date: day}
		byDay[day] = a
		return a
	}
	for _, f := range files {
		t, err := time.Parse(time.RFC3339Nano, f.ModTime)
		if err != nil {
			continue
		}
		a := get(t.Format("2006-01-02"))
		a.FilesModified++
		a.BytesModified += f.Size
		if strings.HasPrefix(f.Path, "collection/inbox/raw_input_") {
			if day := dayRegex.FindString(f.Path); day != "" {
				get(day).InputBytes += f.Size
			}
		}
	}
	out := make([]Activity, 0, len(byDay))
	for _, a := range byDay {
		out = append(out, *a)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Date < out[j].Date })
	return out, nil
}

// resolve maps a request path to a file inside root, refusing anything that escapes it, hidden
// paths and non-note extensions.
func (s *Server) resolve(rel string) (string, error) {
	rel = filepath.FromSlash(strings.TrimPrefix(rel, "/"))
	if rel == "" || !filepath.IsLocal(rel) {
		return "", errors.New("bad path")
	}
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		if hidden(part) {
			return "", errors.New("hidden paths are not available")
		}
	}
	if !editable[strings.ToLower(filepath.Ext(rel))] {
		return "", errors.New("only markdown and text files are available")
	}
	full := filepath.Join(s.Root, rel)
	// Refuse symlinks that lead outside the root.
	rootReal, err := filepath.EvalSymlinks(s.Root)
	if err != nil {
		return "", err
	}
	check := full
	if _, err := os.Lstat(full); err != nil {
		check = filepath.Dir(full)
	}
	if real, err := filepath.EvalSymlinks(check); err == nil {
		r, err := filepath.Rel(rootReal, real)
		if err != nil || (r != "." && !filepath.IsLocal(r)) {
			return "", errors.New("path leaves the notes directory")
		}
	}
	return full, nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func httpError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

// Handler returns the UI's HTTP handler. All URLs in the pages are relative.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/info", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, 200, map[string]string{"root": s.Root})
	})
	mux.HandleFunc("/api/files", func(w http.ResponseWriter, r *http.Request) {
		files, err := ListFiles(s.Root)
		if err != nil {
			httpError(w, 500, err.Error())
			return
		}
		writeJSON(w, 200, files)
	})
	mux.HandleFunc("/api/activity", func(w http.ResponseWriter, r *http.Request) {
		a, err := ActivityByDay(s.Root)
		if err != nil {
			httpError(w, 500, err.Error())
			return
		}
		writeJSON(w, 200, a)
	})
	mux.HandleFunc("/api/links", func(w http.ResponseWriter, r *http.Request) {
		l, err := Links(s.Root)
		if err != nil {
			httpError(w, 500, err.Error())
			return
		}
		writeJSON(w, 200, l)
	})
	mux.HandleFunc("/api/file", s.handleFile)
	mux.HandleFunc("/api/link", s.handleLink)
	mux.HandleFunc("/api/move", s.handleMove)

	sub, _ := fs.Sub(staticFiles, "static")
	mux.Handle("/", http.FileServer(http.FS(sub)))
	return mux
}

func (s *Server) handleFile(w http.ResponseWriter, r *http.Request) {
	full, err := s.resolve(r.URL.Query().Get("path"))
	if err != nil {
		httpError(w, 400, err.Error())
		return
	}
	switch r.Method {
	case http.MethodGet:
		b, err := os.ReadFile(full)
		if err != nil {
			httpError(w, 404, "no such file")
			return
		}
		info, _ := os.Stat(full)
		writeJSON(w, 200, map[string]any{"path": r.URL.Query().Get("path"), "content": string(b),
			"modTime": info.ModTime().Format(time.RFC3339Nano)})
	case http.MethodPut:
		// baseModTime guards against overwriting a change made since the page loaded the file.
		// An empty value is only accepted for a new file.
		base := r.URL.Query().Get("baseModTime")
		if info, err := os.Stat(full); err == nil {
			if base == "" || info.ModTime().Format(time.RFC3339Nano) != base {
				httpError(w, 409, "the file changed since it was loaded; reload it before saving")
				return
			}
		} else if base != "" {
			httpError(w, 409, "the file no longer exists")
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxEditBytes))
		if err != nil {
			httpError(w, 413, "file too large")
			return
		}
		if err := writeAtomic(full, body); err != nil {
			httpError(w, 500, err.Error())
			return
		}
		info, _ := os.Stat(full)
		s.log("Saved note", slog.String("path", full))
		writeJSON(w, 200, map[string]string{"modTime": info.ModTime().Format(time.RFC3339Nano)})
	case http.MethodDelete:
		info, err := os.Lstat(full)
		if err != nil || !info.Mode().IsRegular() {
			httpError(w, 404, "no such file")
			return
		}
		if err := os.Remove(full); err != nil {
			httpError(w, 500, err.Error())
			return
		}
		s.log("Deleted note", slog.String("path", full))
		writeJSON(w, 200, map[string]string{"deleted": r.URL.Query().Get("path")})
	default:
		httpError(w, 405, "method not allowed")
	}
}

// handleLink records a link between two notes: POST /api/link?from=<path>&to=<path>.
func (s *Server) handleLink(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		httpError(w, 405, "method not allowed")
		return
	}
	from, to := r.URL.Query().Get("from"), r.URL.Query().Get("to")
	if err := s.LinkNotes(from, to, time.Now()); err != nil {
		httpError(w, 400, err.Error())
		return
	}
	s.log("Linked notes", slog.String("from", from), slog.String("to", to))
	writeJSON(w, 200, map[string]string{"from": from, "to": to})
}

// mdLink builds a markdown link from the note at fromPath to the note at toPath (both
// slash-separated, relative to the notes directory).
func mdLink(fromPath, toPath string) string {
	rel, err := filepath.Rel(filepath.FromSlash(path.Dir(fromPath)), filepath.FromSlash(toPath))
	if err != nil {
		rel = filepath.FromSlash(toPath)
	}
	segs := strings.Split(filepath.ToSlash(rel), "/")
	esc := strings.NewReplacer("(", "%28", ")", "%29")
	for i, sg := range segs {
		segs[i] = esc.Replace(url.PathEscape(sg))
	}
	text := strings.NewReplacer("[", "", "]", "").Replace(path.Base(toPath))
	return "[" + text + "](" + strings.Join(segs, "/") + ")"
}

// appendLine adds a line at the bottom of a note, separated from prose by a blank line (but
// consecutive link lines stay together).
func appendLine(full, line string) error {
	b, err := os.ReadFile(full)
	if err != nil {
		return err
	}
	text := string(b)
	if text != "" && !strings.HasSuffix(text, "\n") {
		text += "\n"
	}
	if trimmed := strings.TrimRight(text, "\n"); trimmed != "" {
		last := trimmed[strings.LastIndexByte(trimmed, '\n')+1:]
		if !strings.HasPrefix(last, "Linked to ") && !strings.HasPrefix(last, "Linked from ") {
			text += "\n"
		}
	}
	return writeAtomic(full, []byte(text+line+"\n"))
}

// LinkNotes appends "Linked to <link> at <timestamp>" to the from note and "Linked from <link>
// at <timestamp>" to the to note.
func (s *Server) LinkNotes(from, to string, at time.Time) error {
	from, to = strings.TrimPrefix(from, "/"), strings.TrimPrefix(to, "/")
	fromFull, err := s.resolve(from)
	if err != nil {
		return err
	}
	toFull, err := s.resolve(to)
	if err != nil {
		return err
	}
	if path.Clean(from) == path.Clean(to) {
		return errors.New("cannot link a note to itself")
	}
	for _, f := range []string{fromFull, toFull} {
		if info, err := os.Stat(f); err != nil || !info.Mode().IsRegular() {
			return errors.New("both notes must exist")
		}
	}
	ts := at.UTC().Format(time.RFC3339)
	if err := appendLine(fromFull, "Linked to "+mdLink(from, to)+" at "+ts); err != nil {
		return err
	}
	return appendLine(toFull, "Linked from "+mdLink(to, from)+" at "+ts)
}

// relHref builds the (escaped) relative href from a note in directory fromDir to the note at
// target (both slash-separated, relative to the notes directory).
func relHref(fromDir, target string) string {
	rel, err := filepath.Rel(filepath.FromSlash(fromDir), filepath.FromSlash(target))
	if err != nil {
		rel = filepath.FromSlash(target)
	}
	segs := strings.Split(filepath.ToSlash(rel), "/")
	esc := strings.NewReplacer("(", "%28", ")", "%29")
	for i, sg := range segs {
		segs[i] = esc.Replace(url.PathEscape(sg))
	}
	return strings.Join(segs, "/")
}

// rewriteLinks rewrites the markdown links in content, a note that lived in directory oldDir and
// will live in newDir. A link that resolves to oldTarget is pointed at newTarget; when the note
// itself moved (oldDir != newDir), its other relative links are re-based so they still reach the
// same notes. Links inside fenced code blocks, external links and anchors are left alone.
// Link text that is the old file name follows the rename. It reports whether anything changed.
func rewriteLinks(content, oldDir, newDir, oldTarget, newTarget string) (string, bool) {
	changed := false
	inFence := false
	lines := strings.Split(content, "\n")
	for li, line := range lines {
		if t := strings.TrimSpace(line); strings.HasPrefix(t, "```") || strings.HasPrefix(t, "~~~") {
			inFence = !inFence
			continue
		}
		if inFence {
			continue
		}
		idx := linkRegex.FindAllStringSubmatchIndex(line, -1)
		if len(idx) == 0 {
			continue
		}
		var b strings.Builder
		last := 0
		for _, m := range idx {
			// m[2]:m[3] is the href group; m[0]:m[1] the whole link.
			href := line[m[2]:m[3]]
			rest := ""
			if i := strings.IndexByte(href, '#'); i >= 0 {
				href, rest = href[:i], href[i:]
			}
			if href == "" || strings.Contains(href, "://") || strings.HasPrefix(href, "mailto:") {
				continue
			}
			plain := href
			if u, err := url.PathUnescape(href); err == nil {
				plain = u
			}
			abs := strings.HasPrefix(plain, "/")
			var target string
			if abs {
				target = path.Clean(strings.TrimPrefix(plain, "/"))
			} else {
				target = path.Clean(path.Join(oldDir, plain))
			}
			nt := target
			if target == oldTarget {
				nt = newTarget
			}
			if nt == target && (abs || oldDir == newDir) {
				continue
			}
			var nh string
			if abs {
				nh = "/" + nt
			} else {
				nh = relHref(newDir, nt)
			}
			whole := line[m[0]:m[1]]
			hrefStart := m[2] - m[0]
			newWhole := whole[:hrefStart] + nh + rest + whole[hrefStart+(m[3]-m[2]):]
			if target == oldTarget {
				// Keep generated "[old-name.md](...)" link text in step with the new name.
				oldText := "[" + path.Base(oldTarget) + "]"
				if strings.HasPrefix(newWhole, oldText) {
					newWhole = "[" + path.Base(newTarget) + "]" + newWhole[len(oldText):]
				}
			}
			if newWhole == whole {
				continue
			}
			b.WriteString(line[last:m[0]])
			b.WriteString(newWhole)
			last = m[1]
			changed = true
		}
		if last > 0 {
			b.WriteString(line[last:])
			lines[li] = b.String()
		}
	}
	return strings.Join(lines, "\n"), changed
}

// MoveNote renames the note at from to to (which may be in another folder; folders are created as
// needed). Every link in other notes that points at it is rewritten, as are the relative links
// inside the moved note so they still reach what they did. It returns the notes whose content
// was changed (by their new paths).
func (s *Server) MoveNote(from, to string) ([]string, error) {
	from, to = path.Clean(strings.TrimPrefix(from, "/")), path.Clean(strings.TrimPrefix(to, "/"))
	fromFull, err := s.resolve(from)
	if err != nil {
		return nil, err
	}
	toFull, err := s.resolve(to)
	if err != nil {
		return nil, err
	}
	if from == to {
		return nil, errors.New("the note is already there")
	}
	if info, err := os.Lstat(fromFull); err != nil || !info.Mode().IsRegular() {
		return nil, errors.New("no such note")
	}
	if _, err := os.Lstat(toFull); err == nil {
		return nil, errors.New("a note already exists at the destination")
	}
	files, err := ListFiles(s.Root)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(toFull), 0o755); err != nil {
		return nil, err
	}
	if err := os.Rename(fromFull, toFull); err != nil {
		return nil, err
	}
	var updated []string
	var failed []string
	for _, f := range files {
		cur, oldDir, newDir := f.Path, path.Dir(f.Path), path.Dir(f.Path)
		if f.Path == from {
			cur, newDir = to, path.Dir(to)
		}
		full, err := s.resolve(cur)
		if err != nil {
			continue
		}
		b, err := os.ReadFile(full)
		if err != nil {
			continue
		}
		out, changed := rewriteLinks(string(b), oldDir, newDir, from, to)
		if !changed {
			continue
		}
		if err := writeAtomic(full, []byte(out)); err != nil {
			failed = append(failed, cur)
			continue
		}
		updated = append(updated, cur)
	}
	if len(failed) > 0 {
		return updated, fmt.Errorf("moved, but could not update links in: %s", strings.Join(failed, ", "))
	}
	return updated, nil
}

// handleMove moves a note: POST /api/move?from=<path>&to=<path>.
func (s *Server) handleMove(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		httpError(w, 405, "method not allowed")
		return
	}
	from, to := r.URL.Query().Get("from"), r.URL.Query().Get("to")
	updated, err := s.MoveNote(from, to)
	if err != nil {
		httpError(w, 400, err.Error())
		return
	}
	s.log("Moved note", slog.String("from", from), slog.String("to", to))
	if updated == nil {
		updated = []string{}
	}
	writeJSON(w, 200, map[string]any{"from": from, "to": strings.TrimPrefix(path.Clean(to), "/"), "updated": updated})
}

func (s *Server) log(msg string, args ...any) {
	if s.Logger != nil {
		s.Logger.Info(msg, args...)
	}
}

// writeAtomic writes via a temp file and rename, keeping the existing file mode.
func writeAtomic(path string, content []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	mode := os.FileMode(0o644)
	if info, err := os.Stat(path); err == nil {
		mode = info.Mode().Perm()
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".orgo-ui-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if _, err := tmp.Write(content); err != nil {
		tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmp.Name(), mode); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// Serve runs the UI on the port until ctx is done.
func Serve(ctx context.Context, root, port string, logger *slog.Logger) error {
	if root == "" {
		return errors.New("no notes directory for the UI")
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return err
	}
	s := &Server{Root: root, Logger: logger}
	srv := &http.Server{Addr: ":" + port, Handler: s.Handler(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		_ = srv.Shutdown(context.Background())
	}()
	logger.Info("Serving the orgonization UI", slog.String("port", port), slog.String("dir", root))
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("ui server: %w", err)
	}
	return nil
}
