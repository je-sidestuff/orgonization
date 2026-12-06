package templates

import (
	"os"
	"strings"
)

// IncludeGitEnvVar, when set to a true value, makes orgonization see '.git' directories.
const IncludeGitEnvVar = "ORGONIZATION_INCLUDE_GIT"

// includeGitDirs is false by default: '.git' directories are ignored when scanning folders.
var includeGitDirs = envTrue(os.Getenv(IncludeGitEnvVar))

// SetIncludeGitDirs forces orgonization to see (true) or ignore (false) '.git' directories.
func SetIncludeGitDirs(include bool) { includeGitDirs = include }

// IncludeGitDirs reports whether '.git' directories are visible to orgonization.
func IncludeGitDirs() bool { return includeGitDirs }

// shouldIgnoreName reports whether a file or directory with this base name is ignored.
func shouldIgnoreName(name string) bool {
	return name == ".git" && !includeGitDirs
}

func envTrue(v string) bool {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "1", "true", "yes", "on":
		return true
	}
	return false
}
