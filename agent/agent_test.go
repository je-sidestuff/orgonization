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

func TestPassArchivesRawInputOnDayChange(t *testing.T) {
	dir := t.TempDir()
	t0 := time.Date(2024, 3, 20, 23, 50, 0, 0, time.UTC)
	if _, err := Pass(dir, t0); err != nil {
		t.Fatal(err)
	}
	src := filepath.Join(dir, RawInputFile)
	if err := os.MkdirAll(filepath.Dir(src), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(src, []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Pass(dir, t0.Add(5*time.Minute)); err != nil { // 23:55, same day
		t.Fatal(err)
	}
	if _, err := os.Stat(src); err != nil {
		t.Fatalf("rotated within the same day: %v", err)
	}
	if _, err := Pass(dir, t0.Add(15*time.Minute)); err != nil { // 00:05 next day
		t.Fatal(err)
	}
	if _, err := os.Stat(src); !os.IsNotExist(err) {
		t.Fatalf("raw_input.txt should have been moved: %v", err)
	}
	got, err := os.ReadFile(filepath.Join(filepath.Dir(src), "raw_input_2024-03-20.txt"))
	if err != nil || string(got) != "hello" {
		t.Fatalf("archive missing: %q, %v", got, err)
	}
}
