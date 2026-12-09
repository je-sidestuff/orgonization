package templates

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestWeeklyNoteCreatedInNotesRoot(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 6, 16, 0, 0, 0, time.Local) // Sunday of 2026-W49
	tp := newDayTestProcessor(t, dir, &clock)
	if err := tp.InitializeDirectives([]DirectiveConfiguration{GetWeeklyNoteCreationDirective()}); err != nil {
		t.Fatal(err)
	}

	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "collection/weekly-notes/2026-W49.md")
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("weekly note not created: %v", err)
	}
	if !strings.Contains(string(got), "<WEEKLY_NOTES:2026-11-30>") {
		t.Fatalf("unexpected content: %q", got)
	}

	// An existing note is left alone
	if err := os.WriteFile(path, []byte("mine"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	again, _ := os.ReadFile(path)
	if string(again) != "mine" {
		t.Fatalf("note rewritten: %q", again)
	}
}
