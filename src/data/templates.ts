export interface StarterTemplate {
  id: string;
  name: string;
  icon: string;
  category: "Productivity" | "Finance" | "Calendar" | "Knowledge";
  description: string;
  suggestedFileName: string;
  content: string;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: "daily-task-planner",
    name: "Daily Task & Focus Planner",
    icon: "✅",
    category: "Productivity",
    description: "Structured daily checklist with priorities, time blocks, and reflection.",
    suggestedFileName: "Daily Plan {{date}}.md",
    content: `---
title: Daily Focus - {{date}}
icon: "✅"
cover: "forest"
date: "{{date}}"
dateType: "daily"
status: "In Progress"
priority: "High"
tags: [daily, tasks]
---

# Daily Focus — {{date}}

> [!tip] Top 3 Priorities
> Focus on finishing these before checking messages.

## Morning Priorities
- [ ] Primary deep-work milestone
- [ ] Review calendar & upcoming deadlines
- [ ] Quick inbox / notes triage

## Afternoon & Follow-ups
- [ ] Follow up on open tasks
- [ ] Log daily wins and blockers

## End-of-Day Reflection
- **What went well:** 
- **Tomorrow's first step:** 
`,
  },
  {
    id: "monthly-finance-tracker",
    name: "Finance & Expense Entry",
    icon: "💰",
    category: "Finance",
    description: "Track income, bills, or expenses with auto-calculated totals in Database View.",
    suggestedFileName: "Finance/{{title}}.md",
    content: `---
title: {{title}}
icon: "💰"
cover: "charcoal"
date: "{{date}}"
dateType: "payment"
status: "To Do"
category: "Expense"
budget: 500
amount: 120
paid: false
tags: [finance, budget]
---

# {{title}}

> [!info] Payment Summary
> - **Due Date:** {{date}}
> - **Planned Budget:** $500
> - **Amount:** $120

## Breakdown
- [ ] Verify invoice or statement
- [ ] Complete payment before due date
- [ ] Archive confirmation receipt

## Notes
Add vendor details, reference numbers, or notes here.
`,
  },
  {
    id: "birthday-celebration",
    name: "Birthday & Gift Planner",
    icon: "🎂",
    category: "Calendar",
    description: "Remember birthdays on the calendar with gift ideas and budget.",
    suggestedFileName: "Events/{{title}}.md",
    content: `---
title: {{title}}
icon: "🎂"
cover: "crimson"
date: "{{date}}"
dateType: "birthday"
status: "To Do"
amount: 50
tags: [birthday, personal]
---

# 🎂 {{title}}

> [!tip] Celebration Checklist
> - [ ] Pick out gift or card
> - [ ] Send birthday message or call
> - [ ] Plan celebration dinner / meetup

## Gift Ideas
- 
`,
  },
  {
    id: "meeting-notes",
    name: "Meeting & Action Items",
    icon: "📝",
    category: "Productivity",
    description: "Capture attendees, key decisions, and assigned action items.",
    suggestedFileName: "Meetings/{{title}}.md",
    content: `---
title: {{title}}
icon: "📝"
cover: "forest"
date: "{{date}}"
dateType: "meeting"
status: "In Progress"
tags: [meeting]
---

# {{title}}

- **Date:** {{date}}
- **Attendees:** 

## Agenda
1. 

## Decisions Made
- 

## Action Items
- [ ] Follow-up item 1
- [ ] Follow-up item 2
`,
  },
  {
    id: "project-brief",
    name: "Project & Sprint Spec",
    icon: "🚀",
    category: "Knowledge",
    description: "Organize goals, milestones, and linked notes for any project.",
    suggestedFileName: "Projects/{{title}}.md",
    content: `---
title: {{title}}
icon: "🚀"
cover: "forest"
date: "{{date}}"
status: "Backlog"
priority: "Medium"
budget: 0
amount: 0
tags: [project]
---

# {{title}}

> [!info] Objective
> Summarize what success looks like for this project.

## Milestones
- [ ] Scope requirements
- [ ] Build first draft
- [ ] Review & finalize

## Related Notes
- Link related research here using \`[[Note Name]]\`
`,
  },
];

export function renderStarterTemplate(tpl: StarterTemplate, customTitle?: string): string {
  const today = new Date().toISOString().slice(0, 10);
  const title = customTitle?.trim() || tpl.name;
  return tpl.content
    .replace(/\{\{date\}\}/g, today)
    .replace(/\{\{title\}\}/g, title);
}
