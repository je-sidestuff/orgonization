package templates

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// Timeline view: all structured notes found in the files matching a pattern are rendered into one
// self-contained HTML file (the template is embedded, and the events are inlined as JSON) that
// shows them on a timeline with an adjustable time scale. It is re-rendered whenever one of the
// matching files changes.

//go:embed timeline_template.html
var defaultTimelineTemplate string

const (
	// timelineEventsPlaceholder is replaced in the template with the JSON of the events.
	timelineEventsPlaceholder = "{{EVENTS_JSON}}"
	// RawInputWithDatePattern matches rotated raw input files (relative to an input/output folder).
	RawInputWithDatePattern = `^collection/inbox/raw_input_\d{4}-\d{2}-\d{2}\.txt$`
	// TimelineSourcePattern matches the raw input the timeline is built from: the current raw
	// input file and the rotated, dated ones.
	TimelineSourcePattern = `^collection/inbox/raw_input(_\d{4}-\d{2}-\d{2})?\.txt$`
	// TimelineDir is where the timeline is written, relative to the notes root.
	TimelineDir = "view/timeline"
	// TimelineFile is the name of the rendered timeline.
	TimelineFile = "timeline.html"
)

var fileDateRegex = regexp.MustCompile(`\d{4}-\d{2}-\d{2}`)

type timelineEvent struct {
	ID     string `json:"id"`
	Host   string `json:"host"`
	Type   string `json:"type"`
	Medium string `json:"medium"`
	Text   string `json:"text"`
	Time   string `json:"time"`
	// Approx is set when the entry had no timestamp: it is placed at its day, in order.
	Approx bool   `json:"approx"`
	Source string `json:"source"`
	// Path and Hash are set on 'entry' events: the file that changed and its content hash.
	Path string `json:"path,omitempty"`
	Hash string `json:"hash,omitempty"`
}

type timelineData struct {
	Events    []timelineEvent `json:"events"`
	Sources   int             `json:"sources"`
	Generated string          `json:"generated"`
}

// matchingFiles returns the files under the input and output folders whose path relative to the
// folder matches pattern, as a map of absolute path to path relative to its folder.
func (tp *templateProcessor) matchingFiles(pattern *regexp.Regexp) map[string]string {
	found := make(map[string]string)
	seen := make(map[string]bool)
	for _, folder := range append(append([]string{}, tp.inputFileFolderPaths...), tp.outputFileFolderPaths...) {
		if seen[folder] {
			continue
		}
		seen[folder] = true
		_ = filepath.WalkDir(folder, func(path string, d fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if shouldIgnoreName(d.Name()) {
				if d.IsDir() {
					return filepath.SkipDir
				}
				return nil
			}
			if d.IsDir() {
				if path != folder && strings.HasPrefix(d.Name(), ".") {
					return filepath.SkipDir
				}
				return nil
			}
			rel, err := filepath.Rel(folder, path)
			if err != nil {
				return nil
			}
			rel = filepath.ToSlash(rel)
			if pattern.MatchString(rel) {
				if _, dup := found[path]; !dup {
					found[path] = rel
				}
			}
			return nil
		})
	}
	return found
}

// fingerprintFiles hashes the names and content of the files, so a change to any is noticed.
func fingerprintFiles(files map[string]string) string {
	paths := make([]string, 0, len(files))
	for p := range files {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	h := sha256.New()
	for _, p := range paths {
		b, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		fmt.Fprintf(h, "%s\x00%d\x00", p, len(b))
		h.Write(b)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// matchedFilesChanged reports whether the files matching the pattern differ from when the named
// directive last rendered them (or it has never rendered). The new fingerprint is held back until
// commitFingerprint, so a failed render is retried on the next tick.
func (tp *templateProcessor) matchedFilesChanged(directive, pattern string) (bool, error) {
	re, err := regexp.Compile(pattern)
	if err != nil {
		return false, fmt.Errorf("bad file pattern %q: %w", pattern, err)
	}
	fp := fingerprintFiles(tp.matchingFiles(re))
	if tp.pendingFingerprints == nil {
		tp.pendingFingerprints = make(map[string]string)
		tp.fileFingerprints = make(map[string]string)
	}
	tp.pendingFingerprints[directive] = fp
	prev, ok := tp.fileFingerprints[directive]
	return !ok || prev != fp, nil
}

func (tp *templateProcessor) commitFingerprint(directive string) {
	if fp, ok := tp.pendingFingerprints[directive]; ok {
		tp.fileFingerprints[directive] = fp
	}
}

// parseTimelineFile reads the structured entries of one file (header, text, footer; see
// parseInboxEntries), keeping the header fields. A file with no records is one entry.
func parseTimelineFile(content, source string, day time.Time) []timelineEvent {
	var events []timelineEvent
	var header map[string]any
	var text []string
	inEntry := false
	sawRecord := false

	flush := func() {
		body := strings.TrimSpace(strings.Join(text, ""))
		if body == "" {
			return
		}
		str := func(k string) string { s, _ := header[k].(string); return s }
		ev := timelineEvent{ID: str("id"), Host: str("host"), Type: str("type"),
			Medium: str("medium"), Text: body, Source: source,
			Path: str("path"), Hash: str("hash")}
		for _, k := range []string{"time", "timestamp", "at"} {
			if t, err := time.Parse(time.RFC3339, str(k)); err == nil {
				ev.Time = t.Format(time.RFC3339)
				break
			}
		}
		events = append(events, ev)
	}

	for _, l := range docLines2(content) {
		switch recordOf(l) {
		case "header":
			if inEntry {
				flush()
			}
			header = map[string]any{}
			_ = json.Unmarshal([]byte(strings.TrimSpace(l)), &header)
			text, inEntry, sawRecord = nil, true, true
		case "footer":
			if inEntry {
				flush()
			}
			header, text, inEntry, sawRecord = nil, nil, false, true
		case "":
			if inEntry || !sawRecord {
				text = append(text, l)
			}
		default:
			// Other records (injection markers, future tags) are not note text.
		}
	}
	if inEntry || (!sawRecord && len(text) > 0) {
		flush()
	}

	// Entries with no timestamp are placed at their day, one minute apart, in order.
	n := 0
	for i := range events {
		if events[i].Time == "" {
			events[i].Approx = true
			events[i].Time = day.Add(time.Duration(n) * time.Minute).Format(time.RFC3339)
			n++
		}
	}
	return events
}

// buildTimeline gathers the events of all matching files, oldest first.
func (tp *templateProcessor) buildTimeline(pattern *regexp.Regexp) timelineData {
	files := tp.matchingFiles(pattern)
	paths := make([]string, 0, len(files))
	for p := range files {
		paths = append(paths, p)
	}
	sort.Strings(paths)

	loc := tp.now().Location()
	data := timelineData{Events: []timelineEvent{}, Generated: tp.now().Format("2006-01-02 15:04")}
	for _, p := range paths {
		b, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		day := tp.now()
		if info, err := os.Stat(p); err == nil {
			day = info.ModTime()
		}
		if m := fileDateRegex.FindString(files[p]); m != "" {
			if d, err := time.ParseInLocation(dayFormat, m, loc); err == nil {
				day = d
			}
		}
		day = time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, loc)
		data.Events = append(data.Events, parseTimelineFile(string(b), files[p], day)...)
		data.Sources++
	}
	sort.SliceStable(data.Events, func(i, j int) bool { return data.Events[i].Time < data.Events[j].Time })
	return data
}

var generatedRegex = regexp.MustCompile(`"generated":"[^"]*"`)

// stripGenerated removes the generation time, so that an unchanged timeline is not rewritten.
func stripGenerated(s string) string { return generatedRegex.ReplaceAllString(s, `"generated":""`) }

// renderTimeline writes the timeline HTML for the files matching sourcePattern to
// <notes root>/destDir/outName. templateRel optionally names a template file, relative to the
// notes root, to use instead of the built-in one. The file is only written when it changes.
func (tp *templateProcessor) renderTimeline(directive, sourcePattern, destDir, outName, templateRel string) error {
	if tp.notesRootPath == "" {
		return nil
	}
	re, err := regexp.Compile(sourcePattern)
	if err != nil {
		return fmt.Errorf("bad source pattern %q: %w", sourcePattern, err)
	}

	tmpl := defaultTimelineTemplate
	if templateRel != "" {
		b, err := os.ReadFile(filepath.Join(tp.notesRootPath, templateRel))
		if err != nil {
			return fmt.Errorf("reading timeline template: %w", err)
		}
		tmpl = string(b)
	}
	if !strings.Contains(tmpl, timelineEventsPlaceholder) {
		return fmt.Errorf("timeline template has no %s placeholder", timelineEventsPlaceholder)
	}

	// json.Marshal escapes <, > and &, so the data cannot close the script element.
	blob, err := json.Marshal(tp.buildTimeline(re))
	if err != nil {
		return err
	}
	html := strings.Replace(tmpl, timelineEventsPlaceholder, string(blob), 1)

	out := filepath.Join(tp.notesRootPath, destDir, outName)
	if existing, err := os.ReadFile(out); err == nil && stripGenerated(string(existing)) == stripGenerated(html) {
		tp.commitFingerprint(directive)
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(out), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(out, []byte(html), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", out, err)
	}
	tp.logger.Info("Rendered timeline", slog.String("file", out))
	tp.commitFingerprint(directive)
	return nil
}
