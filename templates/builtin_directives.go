package templates

import (
	"fmt"
	"time"
)

// RawInputFile is the inbox file, relative to the input/output folders, that collects raw input
// during a day.
const WeeklyNotesDir = "collection/weekly-notes"

// RawInputFile = "collection/inbox/raw_input.txt"

type builtinDirectiveTriggerClasses struct {
	matchCommandToken DirectiveTriggerClass
	dayChanged        DirectiveTriggerClass
	everyTick         DirectiveTriggerClass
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
		builtinDirectivesInstance.weeklyNoteCreation}
}
