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
