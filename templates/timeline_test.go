package templates

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func setupTimeline(t *testing.T) (dir, out, inbox string, tp *templateProcessor) {
	t.Helper()
	dir = t.TempDir()
	clock := time.Date(2026, 12, 7, 9, 0, 0, 0, time.Local)
	tp = newDayTestProcessor(t, dir, &clock)
	if err := tp.InitializeDirectives([]DirectiveConfiguration{GetNotesTimelineViewDirective()}); err != nil {
		t.Fatal(err)
	}
	out = filepath.Join(dir, TimelineDir, TimelineFile)
	inbox = filepath.Join(dir, "collection/inbox/raw_input_2026-12-04.txt")
	if err := os.MkdirAll(filepath.Dir(inbox), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(inbox, []byte(testInbox), 0o644); err != nil {
		t.Fatal(err)
	}
	return
}

func TestTimelineRenderedFromDatedRawInput(t *testing.T) {
	dir, out, _, tp := setupTimeline(t)

	// Today's (undated) raw input is part of the timeline too.
	if err := os.WriteFile(filepath.Join(dir, RawInputFile), []byte("today only\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	b, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("timeline not written: %v", err)
	}
	html := string(b)
	for _, want := range []string{"first note", "second note", `"medium":"voice"`, "2026-12-04T00:00:00", "<title>Notes Timeline</title>"} {
		if !strings.Contains(html, want) {
			t.Errorf("timeline lacks %q", want)
		}
	}
	if !strings.Contains(html, "today only") || strings.Contains(html, timelineEventsPlaceholder) {
		t.Errorf("timeline has unexpected content")
	}
}

func TestTimelineRerenderedOnlyWhenFilesChange(t *testing.T) {
	_, out, inbox, tp := setupTimeline(t)

	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	// Make the output stale on purpose: an unchanged input must not rewrite it.
	if err := os.WriteFile(out, []byte("stale"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(out); string(b) != "stale" {
		t.Fatal("timeline re-rendered although no matching file changed")
	}

	if err := os.WriteFile(inbox, []byte(testInbox+
		`{"record":"header","id":"c","host":"h","type":"notes","medium":"text"}`+"\nthird note\n"+
		`{"record":"footer","id":"c"}`+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(out); !strings.Contains(string(b), "third note") {
		t.Fatal("timeline not re-rendered after a matching file changed")
	}
}

func TestParseTimelineFileIgnoresMarkersAndUsesHeaderTime(t *testing.T) {
	day := time.Date(2026, 12, 4, 0, 0, 0, 0, time.UTC)
	content := `{"record":"header","id":"a","host":"h","type":"notes","medium":"text","time":"2026-12-04T10:30:00Z"}
timed
{"record":"injection","kind":"weekly-note"}
{"record":"footer","id":"a"}
{"record":"header","id":"b","host":"h","type":"notes","medium":"text"}
untimed
{"record":"footer","id":"b"}
`
	ev := parseTimelineFile(content, "f", day)
	if len(ev) != 2 {
		t.Fatalf("want 2 events, got %d", len(ev))
	}
	if ev[0].Text != "timed" || ev[0].Approx || ev[0].Time != "2026-12-04T10:30:00Z" {
		t.Errorf("bad timed event: %+v", ev[0])
	}
	if ev[1].Text != "untimed" || !ev[1].Approx {
		t.Errorf("bad untimed event: %+v", ev[1])
	}
}
