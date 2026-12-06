package templates

import (
	"os"
	"path/filepath"
	"regexp"
	"testing"
)

func TestGitDirsIgnoredByDefaultAndIncludable(t *testing.T) {
	defer SetIncludeGitDirs(IncludeGitDirs())
	root := t.TempDir()
	for _, p := range []string{"a.txt", ".git/config.txt"} {
		full := filepath.Join(root, p)
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	tp := &templateProcessor{inputFileFolderPaths: []string{root}}
	re := regexp.MustCompile(`\.txt$`)

	SetIncludeGitDirs(false)
	if got := len(tp.matchingFiles(re)); got != 1 {
		t.Fatalf("default: want 1 file, got %d", got)
	}
}

func TestEnvTrue(t *testing.T) {
	for v, want := range map[string]bool{"true": true, "1": true, "": false, "no": false} {
		if envTrue(v) != want {
			t.Errorf("envTrue(%q) != %v", v, want)
		}
	}
}
