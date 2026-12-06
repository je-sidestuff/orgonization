// Package agent runs orgonization continuously against a directory (its IO file tree).
package agent

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/je-sidestuff/orgonization/templates"
)

// StatusFile is written under the working directory on every pass, so it is easy to see the agent is alive.
const StatusFile = ".orgonization/status"

// RawInputFile is the inbox file (under the working directory) that collects raw input during a day.
// When a pass finds the day has changed since the previous pass it is renamed to raw_input_<date>.txt,
// where <date> (2006-01-02) is the day the input was collected.
const RawInputFile = "collection/inbox/raw_input.txt"

// rotateRawInput archives RawInputFile as raw_input_<prev date>.txt if the previous pass (read from the
// status file) was on an earlier calendar day than now. Nothing is overwritten: if the archive name is taken
// the file is left in place. It is a no-op without a status file, an inbox file, or a day change.
func rotateRawInput(dir string, now time.Time) error {
	data, err := os.ReadFile(filepath.Join(dir, StatusFile))
	if err != nil {
		return nil
	}
	var prev time.Time
	for _, l := range strings.Split(string(data), "\n") {
		if v, ok := strings.CutPrefix(l, "last pass: "); ok {
			prev, err = time.Parse(time.RFC3339, strings.TrimSpace(v))
			if err != nil {
				return nil
			}
		}
	}
	if prev.IsZero() {
		return nil
	}
	prev = prev.In(now.Location())
	if !prev.Before(time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())) {
		return nil
	}
	src := filepath.Join(dir, RawInputFile)
	if _, err := os.Stat(src); err != nil {
		return nil
	}
	dst := filepath.Join(filepath.Dir(src), "raw_input_"+prev.Format("2006-01-02")+".txt")
	if _, err := os.Stat(dst); err == nil {
		return nil
	}
	return os.Rename(src, dst)
}

// Pass does one round of work in dir: it makes sure dir exists, makes sure this week's note
// (weekly/<ISO year>-W<ISO week>.md) exists, filled from the builtin weekly template, and
// records the pass in StatusFile. An existing note is never overwritten. It returns the path
// of the week's note.
func Pass(dir string, now time.Time) (string, error) {
	year, week := now.ISOWeek()
	note := filepath.Join(dir, "weekly", fmt.Sprintf("%d-W%02d.md", year, week))
	if err := os.MkdirAll(filepath.Dir(note), 0o755); err != nil {
		return "", err
	}
	if _, err := os.Stat(note); os.IsNotExist(err) {
		if err := os.WriteFile(note, []byte(templates.WeekdaysText(now)), 0o644); err != nil {
			return "", err
		}
	} else if err != nil {
		return "", err
	}
	if err := rotateRawInput(dir, now); err != nil {
		return "", err
	}
	status := filepath.Join(dir, StatusFile)
	if err := os.MkdirAll(filepath.Dir(status), 0o755); err != nil {
		return "", err
	}
	line := fmt.Sprintf("last pass: %s\nweek note: %s\npid: %d\n", now.Format(time.RFC3339), note, os.Getpid())
	return note, os.WriteFile(status, []byte(line), 0o644)
}

// Run makes a pass in dir at once and then every interval until ctx is done, logging each to logf.
func Run(ctx context.Context, dir string, interval time.Duration, logf func(format string, args ...any)) error {
	logf("orgonization agent working on %s (every %s)", dir, interval)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	var lastNote string
	failing := false
	for {
		note, err := Pass(dir, time.Now())
		if err != nil {
			if !failing { // log when failure starts, not on every repeat
				logf("pass failed: %v", err)
			}
			failing = true
		} else {
			if failing {
				logf("pass recovered")
			}
			if note != lastNote { // first pass, or the week rolled over
				logf("pass done, week note %s", note)
			}
			failing = false
			lastNote = note
		}
		select {
		case <-ctx.Done():
			logf("orgonization agent stopping")
			return nil
		case <-ticker.C:
		}
	}
}
