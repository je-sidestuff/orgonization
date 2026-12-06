package templates

import (
	"fmt"
	"time"
)

const (
	// RawInputFile is the inbox file, relative to the input/output folders, that collects raw
	// input during a day.
	RawInputFile = "collection/inbox/raw_input.txt"
	// InboxDir is the inbox directory, relative to the input/output folders. Rotated raw input
	// (raw_input_<date>.txt) is found here.
	InboxDir = "collection/inbox"
	// WeeklyNotesDir is where weekly notes live, relative to the notes root.
	WeeklyNotesDir = "collection/weekly-notes"
	// InboxSectionTitle is the subsection of a day in a weekly note that receives inbox text.
	InboxSectionTitle = "From Inbox"
)

type builtinDirectiveTriggerClasses struct {
	matchCommandToken DirectiveTriggerClass
	dayChanged        DirectiveTriggerClass
	everyTick         DirectiveTriggerClass
	matchFileChanged  DirectiveTriggerClass
}

var builtinDirectiveTriggerClassesInstance = &builtinDirectiveTriggerClasses{
	matchCommandToken: DirectiveTriggerClass{
		Name: "MatchCommandToken",
		AllowedArgs: []DirectiveTriggerArg{
			Pattern,
		},
		Inputs: []DirectiveTriggerCondition{
			TokenMatched,
		},
		Outputs: []DirectiveTriggerTarget{
			MatchedToken,
		},
	},
	dayChanged: DirectiveTriggerClass{
		Name:        "DayChanged",
		AllowedArgs: []DirectiveTriggerArg{},
		Inputs: []DirectiveTriggerCondition{
			DayChanged,
		},
		Outputs: []DirectiveTriggerTarget{
			NamedFile,
		},
	},
	matchFileChanged: DirectiveTriggerClass{
		Name: "MatchFileChanged",
		AllowedArgs: []DirectiveTriggerArg{
			FilePattern,
		},
		Inputs: []DirectiveTriggerCondition{
			FileChanged,
		},
		Outputs: []DirectiveTriggerTarget{
			MatchedFile,
		},
	},
	everyTick: DirectiveTriggerClass{
		Name:        "AlwaysExecute",
		AllowedArgs: []DirectiveTriggerArg{},
		Inputs: []DirectiveTriggerCondition{
			Always,
		},
		Outputs: []DirectiveTriggerTarget{
			NamedFile,
		},
	},
}

type builtinDirectiveActionClasses struct {
	replaceTokenWithFuncResult DirectiveActionClass
	archiveFileWithDate        DirectiveActionClass
	ensureWeeklyNote           DirectiveActionClass
	injectInbox                DirectiveActionClass
	renderTimeline             DirectiveActionClass
	seedSampleNotes            DirectiveActionClass
	recordFileEntries          DirectiveActionClass
}

var builtinDirectiveActionClassesInstance = &builtinDirectiveActionClasses{
	replaceTokenWithFuncResult: DirectiveActionClass{
		Name: "ReplaceTokenWithFuncResult",
		AllowedArgs: []DirectiveActionArg{
			PassArg,
			FunctionResult,
		},
		Targets: []DirectiveTriggerTarget{
			MatchedToken,
		},
		Effects: []DirectiveActionEffect{
			ReplaceToken,
		},
	},
	archiveFileWithDate: DirectiveActionClass{
		Name: "ArchiveFileWithDate",
		AllowedArgs: []DirectiveActionArg{
			TargetFile,
		},
		Targets: []DirectiveTriggerTarget{
			NamedFile,
		},
		Effects: []DirectiveActionEffect{
			ArchiveFileWithDate,
		},
	},
	ensureWeeklyNote: DirectiveActionClass{
		Name: "EnsureWeeklyNote",
		AllowedArgs: []DirectiveActionArg{
			TargetFile,
		},
		Targets: []DirectiveTriggerTarget{
			NamedFile,
		},
		Effects: []DirectiveActionEffect{
			CreateWeeklyNote,
		},
	},
	renderTimeline: DirectiveActionClass{
		Name: "RenderTimelineHtml",
		AllowedArgs: []DirectiveActionArg{
			SourcePattern,
			DestinationDir,
			TargetFile,
			TemplateFile,
		},
		Targets: []DirectiveTriggerTarget{
			NamedFile,
		},
		Effects: []DirectiveActionEffect{
			RenderTimeline,
		},
	},
	seedSampleNotes: DirectiveActionClass{
		Name: "SeedSampleNotes",
		AllowedArgs: []DirectiveActionArg{
			SourcePattern,
			TargetFile,
		},
		Targets: []DirectiveTriggerTarget{
			NamedFile,
		},
		Effects: []DirectiveActionEffect{
			SeedSampleNotes,
		},
	},
	recordFileEntries: DirectiveActionClass{
		Name: "RecordFileEntries",
		AllowedArgs: []DirectiveActionArg{
			SourcePattern,
			TargetFile,
		},
		Targets: []DirectiveTriggerTarget{
			NamedFile,
		},
		Effects: []DirectiveActionEffect{
			RecordFileEntries,
		},
	},
	injectInbox: DirectiveActionClass{
		Name: "InjectInboxIntoWeeklyNote",
		AllowedArgs: []DirectiveActionArg{
			TargetFile,
			DestinationDir,
			SectionTitle,
		},
		Targets: []DirectiveTriggerTarget{
			NamedFile,
		},
		Effects: []DirectiveActionEffect{
			InjectIntoDaySection,
		},
	},
}

func GetStatusResult(args []string) (string, error) {

	fmt.Println("Called GetStatusResult with args:", args)

	if len(args) < 1 {
		return "OK", nil
	}

	if args[0] == "TIME" {

		return time.Now().Format(time.RFC3339), nil
	}

	return args[0], nil
}

type builtinDirectives struct {
	weeklyNotesDirective DirectiveConfiguration
	statusDirective      DirectiveConfiguration
	rawInputRotation     DirectiveConfiguration
	weeklyNoteCreation   DirectiveConfiguration
	inboxInjection       DirectiveConfiguration
	timelineView         DirectiveConfiguration
	sampleNotesSeed      DirectiveConfiguration
	fileEntries          DirectiveConfiguration
}

var builtinDirectivesInstance = &builtinDirectives{
	weeklyNotesDirective: DirectiveConfiguration{
		Name: "WeeklyNotesReplace",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "UpdateWeeklyNotesToken",
				Class: builtinDirectiveActionClassesInstance.replaceTokenWithFuncResult,
				Args: map[DirectiveActionArg]string{
					PassArg:        "true",
					FunctionResult: `PrintWeekdays`,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "MatchWeeklyNotessToken",
				Class: builtinDirectiveTriggerClassesInstance.matchCommandToken,
				Args: map[DirectiveTriggerArg]string{
					Pattern: `<WEEKLY_NOTES:.{0,10}>`,
				},
			},
		},
	},
	statusDirective: DirectiveConfiguration{
		Name: "StatusCheck",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "UpdateStatusToken",
				Class: builtinDirectiveActionClassesInstance.replaceTokenWithFuncResult,
				Args: map[DirectiveActionArg]string{
					PassArg:        "true",
					FunctionResult: `GetStatusResult`,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "MatchStatusToken",
				Class: builtinDirectiveTriggerClassesInstance.matchCommandToken,
				Args: map[DirectiveTriggerArg]string{
					Pattern: `<PING:.{0,10}>`,
				},
			},
		},
	},
	// When midnight passes, the day's raw input is archived as raw_input_<date>.txt so that
	// the next day starts a fresh raw_input.txt.
	rawInputRotation: DirectiveConfiguration{
		Name: "RawInputRotation",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "ArchiveRawInput",
				Class: builtinDirectiveActionClassesInstance.archiveFileWithDate,
				Args: map[DirectiveActionArg]string{
					TargetFile: RawInputFile,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "MatchDayChange",
				Class: builtinDirectiveTriggerClassesInstance.dayChanged,
				Args:  map[DirectiveTriggerArg]string{},
			},
		},
	},
	// Each week's note is created (once) in the notes repository, under collection/weekly-notes/.
	// It starts with a <WEEKLY_NOTES:> token, which WeeklyNotesReplace expands in place.
	weeklyNoteCreation: DirectiveConfiguration{
		Name: "WeeklyNoteCreation",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "EnsureWeeklyNote",
				Class: builtinDirectiveActionClassesInstance.ensureWeeklyNote,
				Args: map[DirectiveActionArg]string{
					TargetFile: WeeklyNotesDir,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "EveryTick",
				Class: builtinDirectiveTriggerClassesInstance.everyTick,
				Args:  map[DirectiveTriggerArg]string{},
			},
		},
	},
	// Rotated raw input (raw_input_<date>.txt) is copied into that day's section of the weekly
	// note, under a "From Inbox" subsection. Each entry is marked with an injection blob so it
	// is only injected once.
	inboxInjection: DirectiveConfiguration{
		Name: "InboxInjection",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "InjectRotatedInbox",
				Class: builtinDirectiveActionClassesInstance.injectInbox,
				Args: map[DirectiveActionArg]string{
					TargetFile:     InboxDir,
					DestinationDir: WeeklyNotesDir,
					SectionTitle:   InboxSectionTitle,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "EveryTick",
				Class: builtinDirectiveTriggerClassesInstance.everyTick,
				Args:  map[DirectiveTriggerArg]string{},
			},
		},
	},
	// When any rotated raw input file changes, every structured note in them is rendered into a
	// self-contained HTML timeline in the notes repository.
	timelineView: DirectiveConfiguration{
		Name: "NotesTimelineView",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "RenderNotesTimeline",
				Class: builtinDirectiveActionClassesInstance.renderTimeline,
				Args: map[DirectiveActionArg]string{
					SourcePattern:  TimelineSourcePattern,
					DestinationDir: TimelineDir,
					TargetFile:     TimelineFile,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "MatchRawInputChanged",
				Class: builtinDirectiveTriggerClassesInstance.matchFileChanged,
				Args: map[DirectiveTriggerArg]string{
					FilePattern: TimelineSourcePattern,
				},
			},
		},
	},
	// While there is no dated raw input file at all, a sample one from two days ago is written,
	// holding fake example notes (which say so), so the timeline has something to show.
	sampleNotesSeed: DirectiveConfiguration{
		Name: "SampleNotesSeed",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "SeedSampleRawInput",
				Class: builtinDirectiveActionClassesInstance.seedSampleNotes,
				Args: map[DirectiveActionArg]string{
					SourcePattern: RawInputWithDatePattern,
					TargetFile:    InboxDir,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "EveryTick",
				Class: builtinDirectiveTriggerClassesInstance.everyTick,
				Args:  map[DirectiveTriggerArg]string{},
			},
		},
	},
	// When any file in projects, areas, references or resources changes, an 'entry' record
	// (timestamp, path and hash of the file) is appended to the current raw input.
	fileEntries: DirectiveConfiguration{
		Name: "FileEntryRecording",
		DirectiveActions: []DirectiveAction{
			{
				Name:  "RecordFileEntries",
				Class: builtinDirectiveActionClassesInstance.recordFileEntries,
				Args: map[DirectiveActionArg]string{
					SourcePattern: WatchedFilesPattern,
					TargetFile:    RawInputFile,
				},
			},
		},
		DirectiveTriggers: []DirectiveTrigger{
			{
				Name:  "MatchWatchedFileChanged",
				Class: builtinDirectiveTriggerClassesInstance.matchFileChanged,
				Args: map[DirectiveTriggerArg]string{
					FilePattern: WatchedFilesPattern,
				},
			},
		},
	},
}

func GetFileEntryRecordingDirective() DirectiveConfiguration {
	return builtinDirectivesInstance.fileEntries
}

func GetSampleNotesSeedDirective() DirectiveConfiguration {
	return builtinDirectivesInstance.sampleNotesSeed
}

func GetNotesTimelineViewDirective()DirectiveConfiguration {
	return builtinDirectivesInstance.timelineView
}

func GetInboxInjectionDirective() DirectiveConfiguration {
	return builtinDirectivesInstance.inboxInjection
}

func GetWeeklyNoteCreationDirective() DirectiveConfiguration {
	return builtinDirectivesInstance.weeklyNoteCreation
}

func GetRawInputRotationDirective() DirectiveConfiguration {
	return builtinDirectivesInstance.rawInputRotation
}

func GetWeeklyTemplateDirective() DirectiveConfiguration {
	return builtinDirectivesInstance.weeklyNotesDirective
}

func GetDefaultTemplateDirectives() []DirectiveConfiguration {

	return []DirectiveConfiguration{
		builtinDirectivesInstance.weeklyNotesDirective,
		builtinDirectivesInstance.statusDirective,
		builtinDirectivesInstance.rawInputRotation,
		builtinDirectivesInstance.weeklyNoteCreation,
		builtinDirectivesInstance.sampleNotesSeed,
		builtinDirectivesInstance.fileEntries,
		builtinDirectivesInstance.inboxInjection,
		builtinDirectivesInstance.timelineView}
}
