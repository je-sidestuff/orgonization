package templates

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSampleNotesSeededOnlyWhenNoDatedInput(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 7, 9, 0, 0, 0, time.Local)
	tp := newDayTestProcessor(t, dir, &clock)
	if err := tp.InitializeDirectives([]DirectiveConfiguration{GetSampleNotesSeedDirective()}); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	sample := filepath.Join(dir, InboxDir, "raw_input_2026-12-05.txt")
	b, err := os.ReadFile(sample)
	if err != nil {
		t.Fatalf("sample not written: %v", err)
	}
	s := string(b)
	if !strings.Contains(s, "fake example") || !strings.Contains(s, `"time":"2026-12-05T09:12:00`) {
		t.Errorf("unexpected sample content: %s", s)
	}
	if got := len(parseTimelineFile(s, "x", clock)); got != len(sampleNotes) {
		t.Errorf("parsed %d events, want %d", got, len(sampleNotes))
	}

	// With a dated file present (here the sample itself, or a real one), nothing more is added.
	os.Remove(sample)
	other := filepath.Join(dir, InboxDir, "raw_input_2026-11-01.txt")
	if err := os.WriteFile(other, []byte("real\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(sample); err == nil {
		t.Errorf("sample written although a dated file exists")
	}
}
