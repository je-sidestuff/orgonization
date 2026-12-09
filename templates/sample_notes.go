package templates

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// sampleNote is one fake example entry of the sample raw input file.
type sampleNote struct {
	id, medium, clock, text string
}

var sampleNotes = []sampleNote{
	{"sample-1", "text", "09:12", "SAMPLE (fake example): these notes are not real. They were added so the timeline has something to show. Delete this file once you have real notes."},
	{"sample-2", "voice", "11:40", "SAMPLE (fake example): a voice note, shown in a different colour. Call the dentist about the appointment next week."},
	{"sample-3", "text", "11:43", "SAMPLE (fake example): a note a few minutes later, stacked next to the one before it."},
	{"sample-4", "text", "16:05", "SAMPLE (fake example): idea for the project - try a weekly review every Friday afternoon."},
}

// sampleRawInput builds the sample file content for the given day: each entry has a header
// (with a time), the text and a footer.
func sampleRawInput(day time.Time) string {
	var b strings.Builder
	for _, n := range sampleNotes {
		hm := strings.Split(n.clock, ":")
		var h, m int
		fmt.Sscanf(hm[0], "%d", &h)
		fmt.Sscanf(hm[1], "%d", &m)
		at := time.Date(day.Year(), day.Month(), day.Day(), h, m, 0, 0, day.Location())
		hdr, _ := json.Marshal(map[string]string{
			"record": "header", "id": n.id, "host": "sample-host", "type": "notes",
			"medium": n.medium, "time": at.Format(time.RFC3339),
		})
		ftr, _ := json.Marshal(map[string]string{"record": "footer", "id": n.id})
		b.WriteString(string(hdr) + "\n" + n.text + "\n" + string(ftr) + "\n")
	}
	return b.String()
}

// seedSampleNotes writes raw_input_<two days ago>.txt of fake example notes into inboxDir under
// the notes root, but only when no file under the input and output folders matches
// existingPattern (the dated raw input files).
func (tp *templateProcessor) seedSampleNotes(inboxDir, existingPattern string) error {
	if tp.notesRootPath == "" {
		return nil
	}
	re, err := regexp.Compile(existingPattern)
	if err != nil {
		return fmt.Errorf("bad file pattern %q: %w", existingPattern, err)
	}
	if len(tp.matchingFiles(re)) > 0 {
		return nil
	}
	day := tp.now().AddDate(0, 0, -2)
	path := filepath.Join(tp.notesRootPath, inboxDir, "raw_input_"+day.Format(dayFormat)+".txt")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(sampleRawInput(day)), 0o644); err != nil {
		return fmt.Errorf("writing %s: %w", path, err)
	}
	tp.logger.Info("Seeded sample notes", slog.String("file", path))
	return nil
}
