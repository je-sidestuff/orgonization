package templates

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const testWeek = "# Week 2026-W49\n\n" +
	"Monday, Nov 30th:\n---\n\nTuesday, Dec 1st:\n---\n\nWednesday, Dec 2nd:\n---\n\n" +
	"Thursday, Dec 3rd:\n---\n\nFriday, Dec 4th:\n---\n\nSaturday, Dec 5th:\n---\n\nSunday, Dec 6th:"

const testInbox = `{"record":"header","id":"a","host":"h","type":"notes","medium":"text"}
first note
{"record":"footer","id":"a"}
{"record":"header","id":"b","host":"h","type":"notes","medium":"voice"}
second note
{"record":"footer","id":"b"}
`

func setupInjection(t *testing.T) (dir, note, inbox string, tp *templateProcessor, clock *time.Time) {
	t.Helper()
	dir = t.TempDir()
	c := time.Date(2026, 12, 7, 0, 5, 0, 0, time.Local)
	clock = &c
	tp = newDayTestProcessor(t, dir, clock)
	if err := tp.InitializeDirectives([]DirectiveConfiguration{GetInboxInjectionDirective()}); err != nil {
		t.Fatal(err)
	}
	note = filepath.Join(dir, "collection/weekly-notes/2026-W49.md")
	inbox = filepath.Join(dir, "collection/inbox/raw_input_2026-12-04.txt")
	for p, c := range map[string]string{note: testWeek, inbox: testInbox} {
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(c), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return
}

func TestInboxInjectedIntoDaySectionOnce(t *testing.T) {
	_, note, inbox, tp, _ := setupInjection(t)

	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(note)
	want := "Friday, Dec 4th:\n\n### From Inbox\n\nfirst note\n\nsecond note\n\n---\n"
	if !strings.Contains(string(got), want) {
		t.Fatalf("unexpected note:\n%s", got)
	}
	if !strings.Contains(string(got), "Thursday, Dec 3rd:\n---\n") {
		t.Fatalf("other days disturbed:\n%s", got)
	}

	marked, _ := os.ReadFile(inbox)
	if n := strings.Count(string(marked), `"record":"injection"`); n != 2 {
		t.Fatalf("expected 2 markers, got %d:\n%s", n, marked)
	}
	if !strings.Contains(string(marked), "\n{\"record\":\"injection\"") ||
		strings.Index(string(marked), `"record":"injection"`) > strings.Index(string(marked), `"record":"footer"`) {
		t.Fatalf("marker not before the footer:\n%s", marked)
	}

	// A second tick injects nothing more
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	again, _ := os.ReadFile(note)
	if string(again) != string(got) {
		t.Fatalf("injected twice:\n%s", again)
	}
}

func TestInboxInjectionAppendsToExistingSubsection(t *testing.T) {
	_, note, inbox, tp, _ := setupInjection(t)
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}

	// A later entry, with an unrelated marker next to the footer, is added to the same subsection
	b, _ := os.ReadFile(inbox)
	extra := "{\"record\":\"header\",\"id\":\"c\"}\nthird note\n{\"record\":\"tag\",\"tag\":\"x\"}\n{\"record\":\"footer\",\"id\":\"c\"}\n"
	if err := os.WriteFile(inbox, append(b, []byte(extra)...), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(note)
	if !strings.Contains(string(got), "second note\n\nthird note\n\n---\n") {
		t.Fatalf("unexpected note:\n%s", got)
	}
	if strings.Count(string(got), "### From Inbox") != 1 {
		t.Fatalf("subsection duplicated:\n%s", got)
	}
}

func TestInboxInjectionWaitsForDaySection(t *testing.T) {
	_, note, inbox, tp, _ := setupInjection(t)
	if err := os.WriteFile(note, []byte("# Week 2026-W49\n\n<WEEKLY_NOTES:2026-11-30>\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(inbox)
	if string(b) != testInbox {
		t.Fatalf("inbox marked without injection:\n%s", b)
	}
}

func TestInboxInjectionSkipsTodaysFile(t *testing.T) {
	dir, _, _, tp, _ := setupInjection(t)
	today := filepath.Join(dir, "collection/inbox/raw_input_2026-12-07.txt")
	if err := os.WriteFile(today, []byte(testInbox), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := tp.Tick(); err != nil {
		t.Fatal(err)
	}
	b, _ := os.ReadFile(today)
	if string(b) != testInbox {
		t.Fatalf("today's file touched:\n%s", b)
	}
}

func TestInsertIntoSubsectionKeepsFollowingDay(t *testing.T) {
	content := "Monday, Nov 30th:\n---\n\nTuesday, Dec 1st:\nmy note\n---\n"
	got, ok := insertIntoSubsection(content, "Tuesday, Dec 1st:", "From Inbox", []string{"hi"})
	if !ok {
		t.Fatal("day not found")
	}
	want := "Monday, Nov 30th:\n---\n\nTuesday, Dec 1st:\nmy note\n\n### From Inbox\n\nhi\n\n---\n"
	if got != want {
		t.Fatalf("got %q want %q", got, want)
	}
}
