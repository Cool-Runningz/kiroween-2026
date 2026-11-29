---
inclusion: always
---

# Floppygram — Accessibility Standards

Accessibility is non-negotiable. The retro experience must not depend on mouse-only interactions.

## Requirements

- Keyboard navigation for all essential actions
- Semantic HTML and screen-reader support
- Accessible desk objects (photos, letters, links) and sleeve/drive controls
- Visible focus indicators
- WCAG 2.2 AA contrast targets
- Accessible dialogs and menus
- Reduced-motion support (`prefers-reduced-motion`)
- Mute controls for sound
- File picker alternative to drag and drop
- Live announcements for upload progress, save status, and errors
- Logical focus management when opening/closing dialogs and the opened-item modal

## Testing

- Automated accessibility checks (e.g., axe) during development
- Manual keyboard testing for all essential workflows
- Screen-reader testing for essential workflows
- Integrate checks into implementation, not as a separate phase
