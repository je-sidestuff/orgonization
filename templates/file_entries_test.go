package templates

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestFileEntriesRecordedOncePerChange(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 7, 9, 0, 0, 0, time.Local)
	tp := newDayTestProcessor(t, dir, &clock)
	if err := tp.InitializeDirectives([]DirectiveConfiguration{
		GetFileEntryRecordingDirective(), GetInboxInjectionDirective(), GetNotesTimelineViewDirective(),
	}); err != nil {
		t.Fatal(err)
	}
	watched := filepath.Join(dir, "projects/a.md")
	ignored := filepath.Join(dir, "other/b.md")
	for _, p := range []string{watched, ignored} {
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("v1"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	raw := filepath.Join(dir, RawInputFile)
	read := func() string { b, _ := os.ReadFile(raw); return string(b) }

	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	got := read()
	if strings.Count(got, `"type":"entry"`) != 1 || !strings.Contains(got, `"path":"projects/a.md"`) ||
		!strings.Contains(got, `"hash":"`) || !strings.Contains(got, `"time":"2026-12-07T09:00:00`) ||
		!strings.Contains(got, `"record":"footer"`) || strings.Contains(got, "other/b.md") {
		t.Fatalf("bad raw input:\n%s", got)
	}

	// Unchanged: nothing more; and a restarted processor does not record it again either.
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	tp2 := newDayTestProcessor(t, dir, &clock)
	if err := tp2.InitializeDirectives([]DirectiveConfiguration{GetFileEntryRecordingDirective()}); err != nil {
		t.Fatal(err)
	}
	if err := tp2.Tick(); err != nil {
		t.Fatal(err)
	}
	if strings.Count(read(), `"type":"entry"`) != 1 {
		t.Fatalf("entry recorded again without a change:\n%s", read())
	}

	if err := os.WriteFile(watched, []byte("v2"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if strings.Count(read(), `"type":"entry"`) != 2 {
		t.Fatalf("change not recorded:\n%s", read())
	}

	// Entries are shown on the timeline.
	html, err := os.ReadFile(filepath.Join(dir, TimelineDir, TimelineFile))
	if err != nil || !strings.Contains(string(html), `"type":"entry"`) || !strings.Contains(string(html), `"path":"projects/a.md"`) {
		t.Fatalf("entries not on the timeline (err %v)", err)
	}
}

func TestEntriesAreNotInjected(t *testing.T) {
	lines := docLines2(`{"record":"header","id":"e","type":"entry","path":"projects/a.md","hash":"x"}
File changed: projects/a.md
{"record":"footer","id":"e"}
`)
	for _, e := range parseInboxEntries(lines) {
		if !e.skip {
			t.Fatalf("entry not skipped: %+v", e)
		}
	}
}
