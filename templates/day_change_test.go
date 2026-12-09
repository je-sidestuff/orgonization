package templates

import (
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func newDayTestProcessor(t *testing.T, dir string, clock *time.Time) *templateProcessor {
	t.Helper()
	cfg, err := GetDirectoryFilesystemConfiguration(dir)
	if err != nil {
		t.Fatal(err)
	}
	tp := NewTemplateProcessor("test", slog.LevelError).(*templateProcessor)
	tp.now = func() time.Time { return *clock }
	if err := tp.InitializeFilesystem(cfg); err != nil {
		t.Fatal(err)
	}
	if err := tp.InitializeDirectives([]DirectiveConfiguration{GetRawInputRotationDirective()}); err != nil {
		t.Fatal(err)
	}
	return tp
}

func writeInbox(t *testing.T, dir, content string) string {
	t.Helper()
	p := filepath.Join(dir, RawInputFile)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestRawInputRotatesWhenDayChanges(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 6, 23, 59, 0, 0, time.Local)
	tp := newDayTestProcessor(t, dir, &clock)
	input := writeInbox(t, dir, "hello")

	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(input); err != nil {
		t.Fatalf("raw input moved without a day change: %v", err)
	}

	clock = time.Date(2026, 12, 7, 0, 1, 0, 0, time.Local)
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(input); !os.IsNotExist(err) {
		t.Fatalf("raw_input.txt should have moved, stat err: %v", err)
	}
	got, err := os.ReadFile(filepath.Join(dir, "collection/inbox/raw_input_2026-12-06.txt"))
	if err != nil || string(got) != "hello" {
		t.Fatalf("archive = %q, %v", got, err)
	}

	// New input the next day stays put until the day after
	writeInbox(t, dir, "again")
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(input); err != nil {
		t.Fatalf("raw input moved again on the same day: %v", err)
	}
}

func TestRawInputRotatesAcrossRestart(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 6, 10, 0, 0, 0, time.Local)
	if err := newDayTestProcessor(t, dir, &clock).Tick(); err != nil {
		t.Fatal(err)
	}
	writeInbox(t, dir, "x")

	// A new processor (a restart) two days later still sees the day change
	clock = time.Date(2026, 12, 8, 9, 0, 0, 0, time.Local)
	if err := newDayTestProcessor(t, dir, &clock).Tick(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "collection/inbox/raw_input_2026-12-06.txt")); err != nil {
		t.Fatalf("expected archive named for the last day seen: %v", err)
	}
}

func TestRawInputRotationNeverOverwrites(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 6, 10, 0, 0, 0, time.Local)
	tp := newDayTestProcessor(t, dir, &clock)
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	input := writeInbox(t, dir, "new")
	archive := filepath.Join(dir, "collection/inbox/raw_input_2026-12-06.txt")
	if err := os.WriteFile(archive, []byte("old"), 0o644); err != nil {
		t.Fatal(err)
	}

	clock = time.Date(2026, 12, 7, 0, 5, 0, 0, time.Local)
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(archive); string(got) != "old" {
		t.Fatalf("archive overwritten: %q", got)
	}
	if _, err := os.Stat(input); err != nil {
		t.Fatalf("raw input should stay when archive exists: %v", err)
	}
}

func TestFirstTickDoesNotRotate(t *testing.T) {
	dir := t.TempDir()
	clock := time.Date(2026, 12, 6, 10, 0, 0, 0, time.Local)
	input := writeInbox(t, dir, "x")
	if err := newDayTestProcessor(t, dir, &clock).Tick(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(input); err != nil {
		t.Fatalf("first tick must not rotate: %v", err)
	}
}
