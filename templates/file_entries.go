package templates

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// 'entry' records tell that a file in the notes changed. They are written to the raw input as
// a header, one line of text and a footer, like any other entry:
//
//	{"record":"header","id":"entry-...","host":"...","type":"entry","medium":"file",
//	 "time":"<RFC3339>","path":"projects/a.md","hash":"<sha256>"}
//	File changed: projects/a.md
//	{"record":"footer","id":"entry-..."}
//
// Processing markers (injection blobs) may later be written above the footer. Entries are not
// injected into daily notes, but they are shown on the timeline.

const (
	entryType = "entry"
	// WatchedFilesPattern selects the files that get an entry when they change: anything within
	// the projects, areas, references and resources folders.
	WatchedFilesPattern = `^(projects|areas|references|resources)/.+`
)

// lastRecordedEntryHashes returns, per file path, the hash of the latest 'entry' recorded in the
// raw input files (the current one and the rotated ones).
func (tp *templateProcessor) lastRecordedEntryHashes() map[string]string {
	re := regexp.MustCompile(TimelineSourcePattern)
	last := make(map[string]string)
	lastAt := make(map[string]time.Time)
	for p := range tp.matchingFiles(re) {
		b, err := os.ReadFile(p)
		if err != nil {
			continue
		}
		for _, l := range docLines2(string(b)) {
			if recordOf(l) != "header" {
				continue
			}
			var h map[string]any
			if json.Unmarshal([]byte(strings.TrimSpace(l)), &h) != nil || h["type"] != entryType {
				continue
			}
			path, _ := h["path"].(string)
			hash, _ := h["hash"].(string)
			ts, _ := h["time"].(string)
			at, _ := time.Parse(time.RFC3339, ts)
			if path == "" || hash == "" {
				continue
			}
			if prev, ok := lastAt[path]; !ok || !at.Before(prev) {
				last[path], lastAt[path] = hash, at
			}
		}
	}
	return last
}

func hashFile(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:]), nil
}

// recordFileEntries appends an 'entry' to rawInputRel (under the notes root) for each file
// matching pattern whose hash differs from the one in its latest recorded entry. Because the last
// hashes are read back from the raw input, a restart does not record anything twice.
func (tp *templateProcessor) recordFileEntries(directive, pattern, rawInputRel string) error {
	if tp.notesRootPath == "" {
		return nil
	}
	re, err := regexp.Compile(pattern)
	if err != nil {
		return fmt.Errorf("bad file pattern %q: %w", pattern, err)
	}
	files := tp.matchingFiles(re)
	paths := make([]string, 0, len(files))
	for p := range files {
		paths = append(paths, p)
	}
	sort.Strings(paths)

	recorded := tp.lastRecordedEntryHashes()
	host, _ := os.Hostname()
	var out strings.Builder
	for _, p := range paths {
		hash, err := hashFile(p)
		if err != nil {
			continue
		}
		rel := files[p]
		if recorded[rel] == hash {
			continue
		}
		recorded[rel] = hash
		id := fmt.Sprintf("entry-%d-%s", tp.now().UnixNano(), hash[:8])
		hdr, err := json.Marshal(map[string]string{
			"record": "header", "id": id, "host": host, "type": entryType, "medium": "file",
			"time": tp.now().Format(time.RFC3339), "path": rel, "hash": hash,
		})
		if err != nil {
			return err
		}
		ftr, _ := json.Marshal(map[string]string{"record": "footer", "id": id})
		out.WriteString(string(hdr) + "\nFile changed: " + rel + "\n" + string(ftr) + "\n")
	}
	if out.Len() == 0 {
		tp.commitFingerprint(directive)
		return nil
	}

	target := filepath.Join(tp.notesRootPath, rawInputRel)
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	prefix := ""
	if b, err := os.ReadFile(target); err == nil && len(b) > 0 && b[len(b)-1] != '\n' {
		prefix = "\n"
	}
	f, err := os.OpenFile(target, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	if _, err := f.WriteString(prefix + out.String()); err != nil {
		f.Close()
		return fmt.Errorf("writing %s: %w", target, err)
	}
	if err := f.Close(); err != nil {
		return err
	}
	// The content we may hold for the raw input is stale now.
	delete(tp.pathsToFileContentStrings, target)
	tp.logger.Info("Recorded file entries", slog.String("file", target))
	tp.commitFingerprint(directive)
	return nil
}
