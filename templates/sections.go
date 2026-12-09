package templates

import (
	"regexp"
	"strings"
)

// Section awareness for documents: a weekly note is split into day sections (headed by a line
// like "Monday, Dec 7th:" and ended by the next day heading or a "---" divider), and a day may
// hold markdown subsections ("### From Inbox"). A Cursor is a position in the document that
// text can be inserted at; the useful one is the end of a section.

var dayHeadingRegex = regexp.MustCompile(`^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), [A-Z][a-z]{2} \d{1,2}(st|nd|rd|th):$`)

type docLine struct {
	text       string
	start, end int
}

// docLines splits content into lines which keep their newline, with byte offsets.
func docLines(content string) []docLine {
	parts := strings.SplitAfter(content, "\n")
	lines := make([]docLine, 0, len(parts))
	pos := 0
	for _, p := range parts {
		if p == "" {
			continue
		}
		lines = append(lines, docLine{text: p, start: pos, end: pos + len(p)})
		pos += len(p)
	}
	return lines
}

// Section is a span of a document. Heading starts at HeadingStart, the body at BodyStart, and the
// section ends (exclusive) at End.
type Section struct {
	HeadingStart int
	BodyStart    int
	End          int
}

// Cursor is a byte offset in a document at which text can be inserted.
type Cursor struct {
	Offset int
}

// EndCursor is the cursor just after the last non-blank line of the section's body (or right
// after the heading when the body is empty), so that trailing blank lines stay trailing.
func (s Section) EndCursor(content string) Cursor {
	off := s.BodyStart
	for _, l := range docLines(content[s.BodyStart:s.End]) {
		if strings.TrimSpace(l.text) != "" {
			off = s.BodyStart + l.end
		}
	}
	return Cursor{Offset: off}
}

// Insert returns content with block inserted at the cursor, on lines of its own. A blank line is
// kept between the block and whatever follows.
func (c Cursor) Insert(content, block string) string {
	head, tail := content[:c.Offset], content[c.Offset:]
	if head != "" && !strings.HasSuffix(head, "\n") {
		head += "\n"
	}
	if !strings.HasSuffix(block, "\n") {
		block += "\n"
	}
	if tail != "" && !strings.HasPrefix(tail, "\n") {
		block += "\n"
	}
	return head + block + tail
}

// findDaySection finds the day section with the given heading line.
func findDaySection(content, heading string) (Section, bool) {
	lines := docLines(content)
	for i, l := range lines {
		if strings.TrimSpace(l.text) != heading {
			continue
		}
		end := len(content)
		for _, next := range lines[i+1:] {
			t := strings.TrimSpace(next.text)
			if t == "---" || dayHeadingRegex.MatchString(t) {
				end = next.start
				break
			}
		}
		return Section{HeadingStart: l.start, BodyStart: l.end, End: end}, true
	}
	return Section{}, false
}

// findSubsection finds the markdown subsection "### <title>" inside parent. It ends at the next
// markdown heading or at the end of parent.
func findSubsection(content string, parent Section, title string) (Section, bool) {
	lines := docLines(content[parent.BodyStart:parent.End])
	for i, l := range lines {
		if strings.TrimSpace(l.text) != "### "+title {
			continue
		}
		end := parent.End
		for _, next := range lines[i+1:] {
			if strings.HasPrefix(next.text, "#") {
				end = parent.BodyStart + next.start
				break
			}
		}
		return Section{
			HeadingStart: parent.BodyStart + l.start,
			BodyStart:    parent.BodyStart + l.end,
			End:          end,
		}, true
	}
	return Section{}, false
}

// insertIntoSubsection adds texts to the "### <title>" subsection of the day section with the
// given heading, creating the subsection at the end of the day when needed. It returns false
// when the day section does not exist.
func insertIntoSubsection(content, dayHeadingLine, title string, texts []string) (string, bool) {
	day, ok := findDaySection(content, dayHeadingLine)
	if !ok {
		return content, false
	}
	joined := strings.Join(texts, "\n\n")
	if sub, ok := findSubsection(content, day, title); ok {
		return sub.EndCursor(content).Insert(content, "\n"+joined+"\n"), true
	}
	return day.EndCursor(content).Insert(content, "\n### "+title+"\n\n"+joined+"\n"), true
}
