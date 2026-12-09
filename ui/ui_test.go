package ui

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func setup(t *testing.T) (*Server, string) {
	t.Helper()
	root := t.TempDir()
	must := func(err error) {
		if err != nil {
			t.Fatal(err)
		}
	}
	must(os.MkdirAll(filepath.Join(root, "collection", "inbox"), 0o755))
	must(os.MkdirAll(filepath.Join(root, ".orgonization"), 0o755))
	must(os.WriteFile(filepath.Join(root, "a.md"), []byte("# A\n"), 0o644))
	must(os.WriteFile(filepath.Join(root, "collection", "inbox", "raw_input_2026-01-02.txt"), []byte("hello"), 0o644))
	must(os.WriteFile(filepath.Join(root, ".orgonization", "status"), []byte("x"), 0o644))
	must(os.WriteFile(filepath.Join(root, "image.png"), []byte("x"), 0o644))
	return &Server{Root: root}, root
}

func do(h http.Handler, method, url, body string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(method, url, strings.NewReader(body)))
	return rec
}

func TestListFilesSkipsHiddenAndNonNotes(t *testing.T) {
	_, root := setup(t)
	files, err := ListFiles(root)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, f := range files {
		got = append(got, f.Path)
	}
	if strings.Join(got, ",") != "a.md,collection/inbox/raw_input_2026-01-02.txt" {
		t.Fatalf("unexpected files: %v", got)
	}
}

func TestReadWriteAndConflict(t *testing.T) {
	s, root := setup(t)
	h := s.Handler()

	rec := do(h, "GET", "/api/file?path=a.md", "")
	var f struct{ Content, ModTime string }
	_ = json.Unmarshal(rec.Body.Bytes(), &f)
	if rec.Code != 200 || f.Content != "# A\n" {
		t.Fatalf("read: %d %s", rec.Code, rec.Body)
	}

	// Saving without the base modTime is refused for an existing file.
	if rec := do(h, "PUT", "/api/file?path=a.md", "x"); rec.Code != 409 {
		t.Fatalf("expected conflict, got %d", rec.Code)
	}
	if rec := do(h, "PUT", "/api/file?path=a.md&baseModTime="+f.ModTime, "# New\n"); rec.Code != 200 {
		t.Fatalf("save: %d %s", rec.Code, rec.Body)
	}
	if b, _ := os.ReadFile(filepath.Join(root, "a.md")); string(b) != "# New\n" {
		t.Fatalf("content not saved: %q", b)
	}

	// A new file in a new directory.
	if rec := do(h, "PUT", "/api/file?path=new/dir/n.md", "hi"); rec.Code != 200 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body)
	}
}

func TestPathsAreConfined(t *testing.T) {
	s, root := setup(t)
	h := s.Handler()
	outside := filepath.Join(filepath.Dir(root), "outside.md")
	_ = os.WriteFile(outside, []byte("secret"), 0o644)
	defer os.Remove(outside)
	if err := os.Symlink(outside, filepath.Join(root, "link.md")); err != nil {
		t.Fatal(err)
	}
	for _, p := range []string{"../outside.md", "/etc/passwd", ".orgonization/status", "image.png", "link.md", "a/../../outside.md"} {
		if rec := do(h, "GET", "/api/file?path="+p, ""); rec.Code == 200 {
			t.Errorf("path %q was served", p)
		}
		if rec := do(h, "PUT", "/api/file?path="+p, "x"); rec.Code == 200 {
			t.Errorf("path %q was written", p)
		}
	}
}

func TestActivityAndStatic(t *testing.T) {
	s, _ := setup(t)
	h := s.Handler()
	var a []Activity
	rec := do(h, "GET", "/api/activity", "")
	_ = json.Unmarshal(rec.Body.Bytes(), &a)
	found := false
	for _, d := range a {
		if d.Date == "2026-01-02" && d.InputBytes == 5 {
			found = true
		}
	}
	if !found {
		t.Fatalf("raw input not in activity: %s", rec.Body)
	}
	if rec := do(h, "GET", "/", ""); rec.Code != 200 || !strings.Contains(rec.Body.String(), "orgonization") {
		t.Fatalf("index not served: %d", rec.Code)
	}
}

func TestLinksResolveRelativeAndSkipExternal(t *testing.T) {
	_, root := setup(t)
	body := "[a](../a.md) [again](../a.md#x) [web](https://x.io/a.md) [gone](nope.md) [self](b.md)"
	if err := os.WriteFile(filepath.Join(root, "collection", "b.md"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	links, err := Links(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(links) != 1 || links[0].From != "collection/b.md" || links[0].To != "a.md" {
		t.Fatalf("unexpected links: %+v", links)
	}
}

func TestDeleteNote(t *testing.T) {
	s, root := setup(t)
	h := s.Handler()
	if rec := do(h, "DELETE", "/api/file?path=a.md", ""); rec.Code != 200 {
		t.Fatalf("delete: %d %s", rec.Code, rec.Body)
	}
	if _, err := os.Stat(filepath.Join(root, "a.md")); !os.IsNotExist(err) {
		t.Fatal("a.md should be gone")
	}
	if rec := do(h, "DELETE", "/api/file?path=a.md", ""); rec.Code != 404 {
		t.Fatalf("second delete: %d", rec.Code)
	}
	if rec := do(h, "DELETE", "/api/file?path=../x.md", ""); rec.Code != 400 {
		t.Fatalf("escape: %d", rec.Code)
	}
	if rec := do(h, "DELETE", "/api/file?path=image.png", ""); rec.Code != 400 {
		t.Fatalf("non-note: %d", rec.Code)
	}
}

func TestLinkNotes(t *testing.T) {
	s, root := setup(t)
	h := s.Handler()
	if rec := do(h, "POST", "/api/link?from=a.md&to=collection/inbox/raw_input_2026-01-02.txt", ""); rec.Code != 200 {
		t.Fatalf("link: %d %s", rec.Code, rec.Body)
	}
	a, _ := os.ReadFile(filepath.Join(root, "a.md"))
	if !strings.Contains(string(a), "Linked to [raw_input_2026-01-02.txt](collection/inbox/raw_input_2026-01-02.txt) at ") {
		t.Fatalf("a.md: %q", a)
	}
	b, _ := os.ReadFile(filepath.Join(root, "collection", "inbox", "raw_input_2026-01-02.txt"))
	if !strings.Contains(string(b), "Linked from [a.md](../../a.md) at ") {
		t.Fatalf("target: %q", b)
	}
	if rec := do(h, "POST", "/api/link?from=a.md&to=a.md", ""); rec.Code != 400 {
		t.Fatalf("self link: %d", rec.Code)
	}
	if rec := do(h, "POST", "/api/link?from=a.md&to=missing.md", ""); rec.Code != 400 {
		t.Fatalf("missing: %d", rec.Code)
	}
	if rec := do(h, "GET", "/api/link?from=a.md&to=b.md", ""); rec.Code != 405 {
		t.Fatalf("method: %d", rec.Code)
	}
}

func TestMoveNoteRewritesLinks(t *testing.T) {
	s, root := setup(t)
	write := func(rel, body string) {
		full := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	read := func(rel string) string {
		b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(rel)))
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	write("x/one.md", "see [b](../b.md#top) and [web](https://e.com/b.md) and [img](pic.png)\n```\n[code](../b.md)\n```\n")
	write("b.md", "back to [one](x/one.md) and [abs](/x/one.md) and [a](a.md)\n")
	write("c/d.md", "Linked to [one.md](../x/one.md) at 2026\n")

	updated, err := s.MoveNote("x/one.md", "y/z/two.md")
	if err != nil {
		t.Fatal(err)
	}
	if len(updated) != 3 {
		t.Fatalf("updated: %v", updated)
	}
	if got := read("b.md"); got != "back to [one](y/z/two.md) and [abs](/y/z/two.md) and [a](a.md)\n" {
		t.Fatalf("b.md: %q", got)
	}
	if got := read("c/d.md"); got != "Linked to [two.md](../y/z/two.md) at 2026\n" {
		t.Fatalf("d.md: %q", got)
	}
	want := "see [b](../../b.md#top) and [web](https://e.com/b.md) and [img](../../x/pic.png)\n```\n[code](../b.md)\n```\n"
	if got := read("y/z/two.md"); got != want {
		t.Fatalf("moved: %q", got)
	}
	if _, err := os.Stat(filepath.Join(root, "x", "one.md")); err == nil {
		t.Fatal("old file still exists")
	}
	if _, err := s.MoveNote("b.md", "a.md"); err == nil {
		t.Fatal("expected error for existing destination")
	}
	if _, err := s.MoveNote("b.md", "b.exe"); err == nil {
		t.Fatal("expected error for bad extension")
	}
	if rec := do(s.Handler(), "POST", "/api/move?from=b.md&to=moved/b.md", ""); rec.Code != 200 {
		t.Fatalf("move: %d %s", rec.Code, rec.Body)
	}
}
