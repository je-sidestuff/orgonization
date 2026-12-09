package templates

import (
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const (
	// dayFormat is the date layout used for the last-seen-day state and for archived file names.
	dayFormat = "2006-01-02"
	// lastDayFileName is the state file, in the orgo directory, which remembers the last day a
	// tick was seen so that a day change is noticed even across restarts.
	lastDayFileName = "last_tick_day"
)

// dayChange describes a midnight that passed since the previous tick.
type dayChange struct {
	// previousDay is the last day (dayFormat) that was seen before the change.
	previousDay string
}

// detectDayChange compares today with the last day a tick was seen, and records today. It returns
// nil unless an earlier day was last seen. The first ever tick never counts as a change.
func (tp *templateProcessor) detectDayChange() *dayChange {
	today := tp.now().Format(dayFormat)

	if tp.lastTickDay == "" {
		tp.lastTickDay = tp.readLastTickDay()
	}
	previous := tp.lastTickDay
	if previous == today {
		return nil
	}

	tp.lastTickDay = today
	tp.writeLastTickDay(today)

	// Only a move forward is a day change (a clock that stepped back just resets the record).
	if previous == "" || previous > today {
		return nil
	}
	tp.logger.Info("Day changed", slog.String("from", previous), slog.String("to", today))
	return &dayChange{previousDay: previous}
}

func (tp *templateProcessor) lastTickDayPath() string {
	if tp.orgoDirectoryPath == "" {
		return ""
	}
	return filepath.Join(tp.orgoDirectoryPath, lastDayFileName)
}

func (tp *templateProcessor) readLastTickDay() string {
	path := tp.lastTickDayPath()
	if path == "" {
		return ""
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	day := strings.TrimSpace(string(data))
	if _, err := time.Parse(dayFormat, day); err != nil {
		return ""
	}
	return day
}

func (tp *templateProcessor) writeLastTickDay(day string) {
	path := tp.lastTickDayPath()
	if path == "" {
		return
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err == nil {
		err = os.WriteFile(path, []byte(day+"\n"), 0o644)
		if err != nil {
			tp.logger.Warn("Could not record last tick day", slog.String("error", err.Error()))
		}
	} else {
		tp.logger.Warn("Could not record last tick day", slog.String("error", err.Error()))
	}
}

// archiveFileWithDate renames the file at relPath, under each of the input and output folders, to
// carry the previous day in its name: dir/name.ext becomes dir/name_<day>.ext. Files that do not
// exist are skipped, and an existing archive is never overwritten.
func (tp *templateProcessor) archiveFileWithDate(relPath string, change *dayChange) error {
	seen := make(map[string]bool)
	ext := filepath.Ext(relPath)
	archiveRel := strings.TrimSuffix(relPath, ext) + "_" + change.previousDay + ext

	for _, folder := range append(append([]string{}, tp.inputFileFolderPaths...), tp.outputFileFolderPaths...) {
		if seen[folder] {
			continue
		}
		seen[folder] = true

		src := filepath.Join(folder, relPath)
		dst := filepath.Join(folder, archiveRel)
		if _, err := os.Stat(src); err != nil {
			continue
		}
		if _, err := os.Stat(dst); err == nil {
			tp.logger.Warn("Archive already exists, leaving file in place",
				slog.String("file", src), slog.String("archive", dst))
			continue
		}
		if err := os.Rename(src, dst); err != nil {
			return fmt.Errorf("archiving %s: %w", src, err)
		}
		tp.logger.Info("Archived file", slog.String("file", src), slog.String("archive", dst))

		// The content we hold for this file is stale now.
		delete(tp.pathsToFileContentStrings, src)
	}
	return nil
}
