package templates

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Rotated raw input files (raw_input_<date>.txt) hold jsonl entries:
//
//	{"record":"header",...}
//	<text>
//	{"record":"injection",...}   <- zero or more marker blobs, immediately before the footer
//	{"record":"footer",...}
//
// A file without any header/footer is treated as one entry whose markers go at the end.
// Markers are any JSON objects with a "record" field sitting directly above the footer, so other
// kinds of markers (e.g. tags) can be added later without disturbing injection.

const (
	injectionRecord  = "injection"
	weeklyNoteKind   = "weekly-note"
	rotatedInboxName = `^raw_input_(\d{4}-\d{2}-\d{2})\.txt$`
)

var rotatedInboxRegex = regexp.MustCompile(rotatedInboxName)

// injectionMarker is the blob written before the footer once an entry's text is in a weekly note.
type injectionMarker struct {
	Record  string `json:"record"`
	Kind    string `json:"kind"`
	Target  string `json:"target"`
	Section string `json:"section"`
	At      string `json:"at"`
}

type inboxEntry struct {
	text       string
	markerAt   int // index in the file's lines at which a new marker is inserted
	injected   bool
	hasContent bool
	// skip marks entries which are not notes (type 'entry'): they are never injected.
	skip bool
}

// recordOf returns the "record" field of a line that is a JSON object, or "".
func recordOf(line string) string {
	t := strings.TrimSpace(line)
	if !strings.HasPrefix(t, "{") {
		return ""
	}
	var obj map[string]any
	if err := json.Unmarshal([]byte(t), &obj); err != nil {
		return ""
	}
	rec, _ := obj["record"].(string)
	return rec
}

// headerType returns the "type" field of a header record line, or "".
func headerType(line string) string {
	if recordOf(line) != "header" {
		return ""
	}
	var obj map[string]any
	if err := json.Unmarshal([]byte(strings.TrimSpace(line)), &obj); err != nil {
		return ""
	}
	t, _ := obj["type"].(string)
	return t
}

func isInjectionMarker(line string) bool {
	if recordOf(line) != injectionRecord {
		return false
	}
	var m injectionMarker
	if err := json.Unmarshal([]byte(strings.TrimSpace(line)), &m); err != nil {
		return false
	}
	return m.Kind == weeklyNoteKind
}

// buildInboxEntry makes the entry for lines[from:to] (to is the footer line, or the end).
func buildInboxEntry(lines []string, from, to int) inboxEntry {
	m := to
	for m > from && recordOf(lines[m-1]) != "" {
		m--
	}
	e := inboxEntry{markerAt: to}
	if from > 0 && headerType(lines[from-1]) == entryType {
		e.skip = true
	}
	for _, l := range lines[m:to] {
		if isInjectionMarker(l) {
			e.injected = true
		}
	}
	e.text = strings.TrimRight(strings.TrimLeft(strings.Join(lines[from:m], ""), "\r\n"), " \t\r\n")
	e.hasContent = e.text != ""
	return e
}

func parseInboxEntries(lines []string) []inboxEntry {
	var entries []inboxEntry
	start := -1
	sawRecord := false
	for i, l := range lines {
		switch recordOf(l) {
		case "header":
			if start >= 0 {
				entries = append(entries, buildInboxEntry(lines, start, i))
			}
			start = i + 1
			sawRecord = true
		case "footer":
			if start >= 0 {
				entries = append(entries, buildInboxEntry(lines, start, i))
				start = -1
			}
			sawRecord = true
		}
	}
	if start >= 0 {
		entries = append(entries, buildInboxEntry(lines, start, len(lines)))
	} else if !sawRecord && len(lines) > 0 {
		entries = append(entries, buildInboxEntry(lines, 0, len(lines)))
	}
	return entries
}

// markInjected returns the file content with a marker inserted before the footer of each entry.
func markInjected(lines []string, entries []inboxEntry, marker string) string {
	out := slices.Clone(lines)
	for i := len(entries) - 1; i >= 0; i-- {
		at := entries[i].markerAt
		if at > 0 && !strings.HasSuffix(out[at-1], "\n") {
			out[at-1] += "\n"
		}
		out = slices.Insert(out, at, marker+"\n")
	}
	return strings.Join(out, "")
}

// readCurrent returns the content we hold for a path (it may have changed in this tick), or the
// file from disk.
func (tp *templateProcessor) readCurrent(path string) (string, error) {
	if c, ok := tp.pathsToFileContentStrings[path]; ok {
		return c, nil
	}
	b, err := os.ReadFile(path)
	return string(b), err
}

func (tp *templateProcessor) writeCurrent(path, content string) error {
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		return err
	}
	if _, ok := tp.pathsToFileContentStrings[path]; ok {
		tp.pathsToFileContentStrings[path] = content
	}
	return nil
}

// injectInboxIntoWeeklyNotes copies the text of rotated raw input files in inboxDir (under each
// input and output folder) that was not yet injected into the "### sectionTitle" subsection of
// that day, in the weekly note in destDir under the notes root. Each entry is then marked so it
// is injected once. When the weekly note or its day section does not exist, the file is left
// for a later tick.
func (tp *templateProcessor) injectInboxIntoWeeklyNotes(inboxDir, destDir, sectionTitle string) error {
	if tp.notesRootPath == "" {
		return nil
	}
	today := tp.now().Format(dayFormat)

	seen := make(map[string]bool)
	for _, folder := range append(append([]string{}, tp.inputFileFolderPaths...), tp.outputFileFolderPaths...) {
		dir := filepath.Join(folder, inboxDir)
		if seen[dir] {
			continue
		}
		seen[dir] = true

		files, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, f := range files {
			m := rotatedInboxRegex.FindStringSubmatch(f.Name())
			if f.IsDir() || m == nil || m[1] >= today {
				continue
			}
			day, err := time.ParseInLocation(dayFormat, m[1], tp.now().Location())
			if err != nil {
				continue
			}
			if err := tp.injectInboxFile(filepath.Join(dir, f.Name()), day, destDir, sectionTitle); err != nil {
				return err
			}
		}
	}
	return nil
}

func (tp *templateProcessor) injectInboxFile(path string, day time.Time, destDir, sectionTitle string) error {
	raw, err := tp.readCurrent(path)
	if err != nil {
		return fmt.Errorf("reading %s: %w", path, err)
	}
	lines := docLines2(raw)

	var pending []inboxEntry
	var texts []string
	for _, e := range parseInboxEntries(lines) {
		if e.injected || e.skip {
			continue
		}
		pending = append(pending, e)
		if e.hasContent {
			texts = append(texts, e.text)
		}
	}
	if len(pending) == 0 {
		return nil
	}

	notePath := filepath.Join(tp.notesRootPath, destDir, weeklyNoteName(day))
	if len(texts) > 0 {
		note, err := tp.readCurrent(notePath)
		if err != nil {
			tp.logger.Debug("No weekly note to inject into yet", slog.String("note", notePath))
			return nil
		}
		updated, ok := insertIntoSubsection(note, dayHeading(day), sectionTitle, texts)
		if !ok {
			tp.logger.Debug("Weekly note has no section for the day yet",
				slog.String("note", notePath), slog.String("day", dayHeading(day)))
			return nil
		}
		if err := tp.writeCurrent(notePath, updated); err != nil {
			return fmt.Errorf("writing %s: %w", notePath, err)
		}
		tp.logger.Info("Injected inbox into weekly note",
			slog.String("inbox", path), slog.String("note", notePath), slog.Int("entries", len(texts)))
	}

	blob, err := json.Marshal(injectionMarker{
		Record:  injectionRecord,
		Kind:    weeklyNoteKind,
		Target:  filepath.Join(destDir, weeklyNoteName(day)),
		Section: sectionTitle,
		At:      tp.now().Format(time.RFC3339),
	})
	if err != nil {
		return err
	}
	if err := tp.writeCurrent(path, markInjected(lines, pending, string(blob))); err != nil {
		return fmt.Errorf("marking %s: %w", path, err)
	}
	return nil
}

// docLines2 splits content into lines which keep their newline.
func docLines2(content string) []string {
	var lines []string
	for _, l := range docLines(content) {
		lines = append(lines, l.text)
	}
	return lines
}
