package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/je-sidestuff/orgonization/agent"
	"github.com/je-sidestuff/orgonization/templates"
)

// dirEnvVar names the working directory of the agent when -dir is not given.
const dirEnvVar = "ORGONIZATION_DIR"

// runAgent runs the agent in dir until interrupted or terminated.
func runAgent(dir string, interval time.Duration) {
	if dir == "" {
		dir = os.Getenv(dirEnvVar)
	}
	if dir == "" {
		fmt.Fprintf(os.Stderr, "agent needs a working directory: give -dir or set %s\n", dirEnvVar)
		os.Exit(1)
	}
	abs, err := filepath.Abs(dir)
	if err != nil {
		fmt.Fprintf(os.Stderr, "bad directory %q: %v\n", dir, err)
		os.Exit(1)
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := agent.Run(ctx, abs, interval, log.Printf); err != nil {
		fmt.Fprintf(os.Stderr, "agent failed: %v\n", err)
		os.Exit(1)
	}
}

func handleBuiltinTemplate(builtin string) {
	switch builtin {
	case "weekly":
		handleWeeklyTemplate()
	default:
		fmt.Printf("Unknown builtin template: %s\n", builtin)
		os.Exit(1)
	}
}

func handleWeeklyTemplate() {
	err := templates.PrintWeekdays(time.Now())
	if err != nil {
		fmt.Printf("Error generating weekly template: %v\n", err)
		os.Exit(1)
	}
}

func main() {

	// Define the main command and subcommands as separate flag sets
	var mainCmd = flag.NewFlagSet(os.Args[0], flag.ExitOnError)

	// Usage comment explaining how to use the CLI tool
	usage := `

	The goorganizethings module is a Go executable capable of running one-off CLI commands, as a local-only agent, or as a server.

	Usage:
	%s <subcommand> [flags]

	Available Subcommands:
	template: Outputs a specified populated template or performs a one-off processing of an IO file tree
	agent:    Runs continuously as an agent, watching an IO file tree and performing updates according to its configuration
	server:   Runs as an agent backed by a server, allowing a client to make updates while IO file tree processing is conducted

	Flags:
	-h, --help    show help message

	**Subcommand-specific flags are available. Run the subcommand with the "-h" flag for details.**

`

	// Help flag
	var help bool
	mainCmd.BoolVar(&help, "h", false, "show help message")
	mainCmd.BoolVar(&help, "help", false, "show help message (shorthand)")

	// Print usage message and exit if help flag is set or arguments are incorrect
	if help || len(os.Args) < 2 {
		fmt.Fprintf(os.Stderr, usage, os.Args[0])
		os.Exit(1)
	}

	// Define template subcommand and its flags
	templateCmd := flag.NewFlagSet("template", flag.ExitOnError)
	var buildTarget string
	templateCmd.StringVar(&buildTarget, "file", "", "Top level file to run templating on.")
	var buildVerbose bool
	templateCmd.BoolVar(&buildVerbose, "verbose", false, "Enable verbose output")
	var templateFlag1 string
	templateCmd.StringVar(&templateFlag1, "recurse", "", "Whether to recurse templating to generated files.")
	var builtin string
	templateCmd.StringVar(&builtin, "builtin", "", "Builtin template to use (optional)")

	// Define agent subcommand and its flags
	agentCmd := flag.NewFlagSet("agent", flag.ExitOnError)
	var agentDir string
	agentCmd.StringVar(&agentDir, "dir", "", "Working directory to organize (default: $"+dirEnvVar+")")
	var agentInterval time.Duration
	agentCmd.DurationVar(&agentInterval, "interval", 30*time.Second, "Time between passes over the working directory")

	// Parse command line arguments with main command
	if err := mainCmd.Parse(os.Args[1:]); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}

	subcmd := os.Args[1]

	// Parse subcommand specific flags based on chosen subcommand
	switch subcmd {
	case "template":
		if err := templateCmd.Parse(os.Args[2:]); err != nil {
			fmt.Println(err)
			os.Exit(1)
		}

		// Handle builtin argument (now optional)
		if builtin != "" {
			handleBuiltinTemplate(builtin)
		}

	case "agent":
		if err := agentCmd.Parse(os.Args[2:]); err != nil {
			fmt.Println(err)
			os.Exit(1)
		}
		runAgent(agentDir, agentInterval)

	default:
		fmt.Fprintf(os.Stderr, "Invalid subcommand: %s", os.Args[1])
		fmt.Fprintf(os.Stderr, usage, os.Args[0])
		os.Exit(1)
	}
}
