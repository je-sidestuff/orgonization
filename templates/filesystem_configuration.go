package templates

import (
	"os/user"
	"path/filepath"
	"strings"
)

type FilesystemConfiguration interface {
	GetName() string
	GetInputFileFolderPaths() []string
	GetOutputFileFolderPaths() []string
	GetConfigPath() string
	GetOrgoDirectoryPath() string
	// GetNotesRootPath is the root of the notes repository orgonization works on. Files that
	// orgonization creates (such as weekly notes) are placed in it. May be empty.
	GetNotesRootPath() string
}

type filesystemConfiguration struct {
	name                  string
	inputFileFolderPaths  []string
	outputFileFolderPaths []string
	configPath            string
	orgoDirectoryPath     string
	notesRootPath         string
}

func newFilesystemConfiguration(name string, inputPaths, outputPaths []string, configPath, orgoPath, notesRoot string) (FilesystemConfiguration, error) {
	expandedInputPaths := make([]string, len(inputPaths))
	for i, path := range inputPaths {
		expanded, err := expandPath(path)
		if err != nil {
			return nil, err
		}
		expandedInputPaths[i] = expanded
	}

	expandedOutputPaths := make([]string, len(outputPaths))
	for i, path := range outputPaths {
		expanded, err := expandPath(path)
		if err != nil {
			return nil, err
		}
		expandedOutputPaths[i] = expanded
	}

	expandedConfigPath, err := expandPath(configPath)
	if err != nil {
		return nil, err
	}

	expandedOrgoPath, err := expandPath(orgoPath)
	if err != nil {
		return nil, err
	}

	expandedNotesRoot := ""
	if notesRoot != "" {
		expandedNotesRoot, err = expandPath(notesRoot)
		if err != nil {
			return nil, err
		}
	}

	return &filesystemConfiguration{
		name:                  name,
		inputFileFolderPaths:  expandedInputPaths,
		outputFileFolderPaths: expandedOutputPaths,
		configPath:            expandedConfigPath,
		orgoDirectoryPath:     expandedOrgoPath,
		notesRootPath:         expandedNotesRoot,
	}, nil
}

func (f *filesystemConfiguration) GetName() string {
	return f.name
}

func (f *filesystemConfiguration) GetInputFileFolderPaths() []string {
	return f.inputFileFolderPaths
}

func (f *filesystemConfiguration) GetOutputFileFolderPaths() []string {
	return f.outputFileFolderPaths
}

func (f *filesystemConfiguration) GetConfigPath() string {
	return f.configPath
}

func (f *filesystemConfiguration) GetOrgoDirectoryPath() string {
	return f.orgoDirectoryPath
}

func (f *filesystemConfiguration) GetNotesRootPath() string {
	return f.notesRootPath
}

func GetDefaultFilesystemConfiguration() (FilesystemConfiguration, error) {
	return newFilesystemConfiguration(
		"default",
		[]string{"~/.orgo/infiles", "~/notes"},
		[]string{"~/.orgo/outfiles", "~/notes"},
		"~/.orgo/config.yaml",
		"~/.orgo/",
		"~/notes",
	)
}

// GetDirectoryFilesystemConfiguration roots the IO file tree at dir, with the orgo directory
// (config and state files) in dir/.orgonization.
func GetDirectoryFilesystemConfiguration(dir string) (FilesystemConfiguration, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	return newFilesystemConfiguration(
		"directory",
		[]string{abs},
		[]string{abs},
		filepath.Join(abs, ".orgonization", "config.yaml"),
		filepath.Join(abs, ".orgonization"),
		abs,
	)
}

func GetEmptyFilesystemConfiguration() (FilesystemConfiguration, error) {
	return newFilesystemConfiguration(
		"empty",
		[]string{},
		[]string{},
		"~/.orgo/config.yaml",
		"~/.orgo/",
		"",
	)
}

func expandPath(path string) (string, error) {
	if strings.HasPrefix(path, "~/") {
		usr, err := user.Current()
		if err != nil {
			return "", err
		}
		return filepath.Join(usr.HomeDir, path[2:]), nil
	}
	return path, nil
}
