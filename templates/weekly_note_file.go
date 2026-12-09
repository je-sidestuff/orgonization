package templates

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"
)

// weeklyNoteName is the file name of the note for the ISO week containing date: <year>-W<week>.md
func weeklyNoteName(date time.Time) string {
	year, week := date.ISOWeek()
	return fmt.Sprintf("%d-W%02d.md", year, week)
}

// weeklyNoteContent is the initial content of a weekly note. The <WEEKLY_NOTES:> token, given
// the Monday of the week, is expanded in place by the WeeklyNotesReplace directive.
func weeklyNoteContent(date time.Time) string {
	offset := (int(date.Weekday()) + 6) % 7
	monday := date.AddDate(0, 0, -offset)
	year, week := date.ISOWeek()
	return fmt.Sprintf("# Week %d-W%02d\n\n<WEEKLY_NOTES:%s>\n", year, week, monday.Format(dayFormat))
}

// ensureWeeklyNote creates the current week's note in relDir under the notes repository root,
// unless it exists already (an existing or edited note is never overwritten). Nothing happens
// when no notes root is configured.
func (tp *templateProcessor) ensureWeeklyNote(relDir string) error {
	if tp.notesRootPath == "" {
		return nil
	}
	now := tp.now()
	path := filepath.Join(tp.notesRootPath, relDir, weeklyNoteName(now))
	if _, err := os.Stat(path); err == nil {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(weeklyNoteContent(now)), 0o644); err != nil {
		return err
	}
	tp.logger.Info("Created weekly note", slog.String("file", path))
	return nil
}
