# MA — MJ Studio Design System

**Status:** Active design direction  
**Version:** 1.1  
**Product:** MJ Studio  
**Design language:** Editorial photography, purposeful minimalism, warm materiality  
**Guiding idea:** Ma (間) — meaningful space

This document is the implementation reference for the MJ Studio interface. Runtime tokens live in mj_shoot-it/src/styles/tokens.css. The root tokens.json mirrors the same system for design tooling. Keep both aligned when tokens change.

## 1. Product experience

MJ Studio serves two audiences with different jobs:

- **Photographer workspace:** prepare and manage private galleries, upload photographs, track client selections and feedback, and manage delivery permissions.
- **Client gallery:** access a private gallery, review photographs, select favourites, leave notes or retouching requests, and download photographs when permitted.

Share visual foundations and interaction components, but do not force both audiences into the same information architecture. The product should reduce manual coordination while making clients confident about what they can do and what has happened after each action.

## 2. Design principles

### Ma — meaningful space
Use spacing to establish hierarchy and give photographs room to breathe. Whitespace must clarify relationships, not hide important actions or waste useful screen area.

### Kanso — essential simplicity
Remove elements that do not help the current task. Prefer familiar controls, clear labels and direct feedback over clever abstractions.

### Shibui — understated refinement
Use restrained colour, expressive typography and subtle rules. Avoid excessive shadows, gradients, decorative badges and ornamental UI.

### Yūgen — quiet depth
Let photography, light, composition and carefully controlled contrast create emotional depth. The interface should support the image rather than compete with it.

### Purposeful creativity
Creativity belongs in composition, image presentation, typography and thoughtful interaction. It must never make the product harder to understand.

**Decision rule:** every visual element should improve understanding, usability, trust or emotional connection.

These are selected design references, not a claim that Japanese aesthetics form one uniform style. Avoid cultural shorthand such as decorative Japanese characters, cherry blossoms, torii gates or generic “Zen” motifs.

## 3. Brand character

| Attribute | Interface expression |
|---|---|
| Creative | Editorial image composition |
| Human | Warm, direct language |
| Purposeful | Clear task hierarchy |
| Refined | Restrained type and detail |
| Trustworthy | Explicit privacy, permissions and feedback |
| Minimal | Only necessary interface elements |

Suggested brand line: **A little space for what matters.**

Supporting ideas: Photography first. People always. Every interaction with intention.

## 4. Colour tokens

The existing warm-paper and forest palette is the product identity. Do not introduce a competing palette without a deliberate design review.

| Token | Hex | Use |
|---|---|---|
| Paper | #F6F3ED | Main application canvas |
| Stone | #EAE6DC | Secondary surfaces |
| Forest | #243C32 | Primary actions and strong emphasis |
| Moss | #2F5343 | Links, active and hover states |
| Earth | #A15437 | Editorial accent and selected highlights |
| Ink | #62665D | Supporting text |
| White | #FFFFFF | Elevated content and image surfaces |
| Border | #DDD8CE | Subtle separators |
| Strong border | #C9C2B5 | Defined control boundaries |

Functional colours are semantic, not decorative:

- Success: #286747
- Warning: #94601D
- Danger: #A33F35
- Information: #315C75

### Colour rules
- Use Forest for the main action in a task area.
- Use Moss for links and active/hover states.
- Use Earth sparingly; it is not a second primary-action colour.
- Use Stone to distinguish a surface without enclosing everything in a card.
- Communicate status with text and colour, never colour alone.
- Recheck contrast for every actual foreground/background pairing and state. Existing tested pairs on Paper do not certify every component combination.

A dark theme is not part of the current implementation. If introduced later, design and test it as a complete theme rather than mechanically inverting colours.

## 5. Typography

| Role | Typeface | Use |
|---|---|---|
| Display/editorial | Baskerville with Georgia fallback | Marketing headlines and occasional editorial moments |
| Interface | Inter Variable | Navigation, controls, labels, body copy and metadata |
| Editorial accent | Baskerville Italic | Occasional captions only |

Avenir Next may remain as a fallback where available, but Inter Variable is the primary interface font.

### Type scale
- Display: 48–64px, regular.
- Page title: 28–36px, regular.
- Section title: 20–24px, medium.
- Card title: 16–18px, medium.
- Body: 14–16px, regular, line-height around 1.6.
- Supporting text: 13–14px.
- Metadata: 12–13px; never use this size for essential instructions.

Use serif typography to create editorial character, not for dense operational text. Avoid overly light interface weights and long uppercase labels.

## 6. Spacing and layout

Use a 4px base scale: 4, 8, 12, 16, 24, 32, 48 and 64px.

- Align related content to a consistent grid.
- Use spacing and subtle dividers before adding another card.
- Keep important actions visible and close to the content they affect.
- Give photographs sufficient room for inspection.
- Avoid nested containers without a clear grouping purpose.

### Responsive behaviour
**Desktop:** the photographer workspace may use a persistent or collapsible sidebar; the gallery grid should use available space; the photo viewer should preserve room for image inspection and supporting details.

**Tablet:** reduce or collapse secondary navigation; retain image prominence and reachable controls.

**Mobile:** prioritise the current task; avoid desktop sidebars; keep selection, comments and delivery actions easy to reach. Aim for touch targets of at least 44 × 44px.

## 7. Icon system

Use **Lucide React** consistently. All shared icon rendering should go through src/design-system/Icon.tsx.

Official reference: https://lucide.dev/icons/

### Icon tokens
| Size | Value | Typical use |
|---|---:|---|
| xs | 14px | Dense metadata only |
| sm | 16px | Inline and compact actions |
| md | 20px | Default controls and navigation |
| lg | 24px | Prominent actions |
| xl | 32px | Empty-state or feature illustration only |

Use a 1.75px stroke, rounded visual language and inherited colour. The shared Icon component is decorative by default. For icon-only controls, provide an accessible name on the interactive control itself; do not rely on an SVG label to make a button accessible.

### Recommended icon vocabulary

| Meaning | Lucide name |
|---|---|
| Home | house |
| Gallery collection | images |
| Create | plus |
| Search | search |
| Settings | settings |
| Account | user-round |
| Notifications | bell |
| Open item | arrow-up-right |
| Select/confirm | check |
| Favourite | heart |
| Comment | message-circle |
| Edit | pencil |
| Upload | upload |
| Download | download |
| Share | share-2 |
| Private/locked | lock |
| View | eye |
| Hidden | eye-off |
| Delete | trash-2 |
| Close | x |
| Back | arrow-left |
| More actions | ellipsis |
| Calendar | calendar-days |
| Time | clock |
| Success | circle-check |
| Warning | triangle-alert |
| Error | circle-alert |
| Help | circle-help |
| Filter | list-filter |
| Sort | arrow-down-up |
| Retry | refresh-cw |

### Icon rules
1. Pair important actions with visible text.
2. Reserve icon-only controls for familiar secondary actions.
3. Give icon-only buttons an aria-label or visible accessible name.
4. Use tooltips on desktop when meaning is not immediately obvious.
5. Keep one icon meaning consistent throughout the product.
6. Do not use icons as decoration or as the only status signal.
7. Keep size, stroke and alignment consistent.
8. Do not introduce emoji as interface icons.

## 8. Shape, borders and elevation

Use restrained geometry:

- Small radius: 4px.
- Default control radius: 6px.
- Larger surface radius: 10px.
- Large panel radius: 14px.
- Pill radius: 999px.

Prefer subtle borders and alignment over shadows. Avoid the hard offset/3D button treatment. Shadows are appropriate only when an element genuinely floats above content, such as a menu, popover or dialog. The printed-photo composition on the marketing page may use a soft physical-paper shadow because it is part of the image presentation.

## 9. Components and interaction

### Buttons
- **Primary:** Forest background, contrasting label; one dominant action per task area.
- **Secondary:** quiet surface or border; supporting actions.
- **Tertiary:** text or low-emphasis control; low-priority actions.

All buttons need clear hover, focus-visible, pressed, disabled and loading states. Avoid competing primary buttons. Prevent duplicate submissions where actions are asynchronous.

### Inputs
Use persistent visible labels. Placeholders are examples, not labels. Keep validation beside the relevant field, explain recovery and preserve user input after recoverable failures.

### Status
Use concise text plus semantic colour. Examples: Draft, Private, Published, Selection pending, Selection received, Delivery available. Do not use status badges as decoration.

### Dialogs and feedback
Use dialogs for decisions requiring focused attention, especially destructive or privacy-sensitive changes. Use concise confirmations such as “Gallery saved” or “Selection submitted.” Never report success before the operation has succeeded.

### Motion
- Fast: 120ms.
- Standard: 180ms.
- Emphasis: 260ms.
- Use motion to clarify state changes, not to decorate.
- Respect prefers-reduced-motion.
- Do not make animation the only way to communicate a state.

## 10. Photography components

### Gallery card
Prioritise the cover photograph, gallery name, client/project context, status and relevant actions. Avoid excessive metadata over the photograph.

### Gallery grid
Use consistent gaps and intentional image ratios. Preserve original aspect ratios in detailed viewing. Lazy-load where appropriate and provide useful loading, empty and error states.

### Photo viewer
Support clear previous/next navigation, full-size inspection where available, selection, photo-specific comments, current-image context and keyboard navigation. Use real image elements for photographs users need to inspect or download.

### Selection
Make unselected, selected, saving, saved, unavailable and failed states distinguishable. The client must never have to guess whether a selection was recorded.

### Comments
Keep comments attached to the relevant photograph. Identify the author, show useful timestamps, distinguish resolved conversations and preserve drafts after recoverable errors.

## 11. Two role-specific surfaces

### Photographer workspace
Optimise for gallery creation, uploads, client access, selection tracking, feedback review, retouching requests and delivery permissions. Surface the next useful action rather than adding a generic analytics dashboard.

### Client gallery
Optimise for private access, comfortable photo review, simple selection, comments, retouching requests and permitted downloads. Do not expose internal studio workflow concepts to clients.

Share tokens and components only when their meaning and behaviour are genuinely shared.

## 12. Privacy and trust

Gallery privacy is a product requirement. Make access, visibility, selection availability and download permissions understandable. The interface must reflect server-enforced permissions; a lock icon or “private” label is not a security control.

Show clear outcomes for access, uploads, saves, selection submission and downloads. Handle expired, revoked, malformed and unauthorised access without exposing private gallery information.

## 13. Accessibility

Target WCAG 2.2 AA:

- Sufficient text and control contrast.
- Visible keyboard focus.
- Semantic HTML and keyboard-operable controls.
- Accessible names for icon-only buttons.
- Visible labels and understandable validation.
- Touch-friendly targets.
- Status updates exposed to assistive technology.
- No colour-only status communication.
- Respect reduced-motion preferences.

Minimalism must not hide essential actions or reduce legibility.

## 14. Implementation map

Runtime tokens live in mj_shoot-it/src/styles/tokens.css. Design-tool tokens live in root tokens.json; keep them aligned.

- Shared icon primitive: mj_shoot-it/src/design-system/Icon.tsx.
- Marketing and shared styles: mj_shoot-it/src/styles.css.
- Photographer features: mj_shoot-it/src/features/studio/.
- Client gallery features: mj_shoot-it/src/features/client-gallery/.

Keep tokens independent of product components. Keep permission and business logic outside presentational components. Reuse a component when the task and behaviour are truly shared, not merely because two screens look similar.

## 15. Implementation priorities

1. **Foundation:** colour, typography, spacing, icon and motion tokens.
2. **Photo review:** gallery grid, photo viewer and selection interaction.
3. **Client feedback:** photo comments, retouching requests and clear submission feedback.
4. **Studio operations:** gallery management, upload, access and delivery status.
5. **Quality:** responsive, keyboard, contrast, loading, empty, error and recovery checks.

Do not redesign every screen in one pass. Prioritise interactions that affect successful photo review and delivery.

## 16. Review checklist

Before approving a screen, ask:

- Is the main task immediately understandable?
- Does every element serve a purpose?
- Is the photograph given appropriate attention?
- Are primary and secondary actions distinguishable?
- Are interactive states visible and understandable?
- Are icons consistent and accessible?
- Does feedback reflect the actual operation result?
- Are privacy and permissions represented accurately?
- Can the screen be used on mobile and with a keyboard?
- Can users recover from loading, network and submission failures?

**Creativity through composition. Purpose through hierarchy. Minimalism through restraint. Trust through clarity. Emotion through photography.**
