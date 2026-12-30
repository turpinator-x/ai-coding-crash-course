# Spec: lesson comments

A "Discussion" section at the bottom of each lesson page. Reasons are in [decisions.md](decisions.md), terms in [GLOSSARY.md](../GLOSSARY.md).

## Behaviour

- Visible to enrolled students, the course's instructor and admins. Others, and PPP-blocked students, see no section.
- Threads are one level deep: newest thread first, replies oldest first. All load at once.
- Plain text with line breaks, 1 to 2,000 characters after trimming.
- Authors can edit (marked "edited") and delete their own comments. Moderators can delete any, but edit only their own.
- Deleting a comment with replies leaves "This comment was deleted". Replies can still be added.
- The placeholder's text is erased, and it is removed with its last reply.
- Comments from the instructor and admins carry a badge.
- The server enforces every rule and checks that the lesson belongs to the course.

## Out of scope

Notifications, approval queue, reporting, resolved status, pagination, formatting.
