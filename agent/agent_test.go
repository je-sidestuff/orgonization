package agent

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestPassCreatesWeekNoteOnceAndRecordsStatus(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "orgotest") // does not exist yet
	now := time.Date(2024, 3, 20, 9, 0, 0, 0, time.UTC)

	note, err := Pass(dir, now)
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(note) != "2024-W12.md" {
		t.Fatalf("unexpected note %s", note)
	}
	if err := os.WriteFile(note, []byte("my edits"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Pass(dir, now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(note)
	if string(got) != "my edits" {
		t.Fatalf("an existing note was overwritten: %q", got)
	}
	status, err := os.ReadFile(filepath.Join(dir, StatusFile))
	if err != nil || !strings.Contains(string(status), "2024-03-20T10:00:00Z") {
		t.Fatalf("status not updated: %q, %v", status, err)
	}
}
