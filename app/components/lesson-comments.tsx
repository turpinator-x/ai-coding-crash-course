import { useEffect, useRef, useState } from "react";
import { useFetcher } from "react-router";
import { Button } from "~/components/ui/button";
import { Textarea } from "~/components/ui/textarea";
import { UserAvatar } from "~/components/user-avatar";
import { MAX_COMMENT_LENGTH } from "~/lib/comments";
import type { CommentThread, CommentView } from "~/services/commentService";

type Viewer = { currentUserId: number; canModerate: boolean };

type ActionResult = { success?: boolean; error?: string };

export function LessonComments({
  threads,
  ...viewer
}: Viewer & { threads: CommentThread[] }) {
  return (
    <section className="mt-10 border-t pt-6">
      <h2 className="mb-4 text-xl font-semibold">Discussion</h2>
      <CommentForm label="Add a comment" submitLabel="Post comment" />

      {threads.length === 0 && (
        <p className="mt-6 text-sm text-muted-foreground">
          No comments yet. Ask a question or start the discussion.
        </p>
      )}

      <ul className="mt-6 space-y-6">
        {threads.map((thread) => (
          <li key={thread.id}>
            <Thread thread={thread} viewer={viewer} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Thread({ thread, viewer }: { thread: CommentThread; viewer: Viewer }) {
  const [replying, setReplying] = useState(false);

  return (
    <>
      <Comment comment={thread} viewer={viewer} />
      <div className="ml-11 mt-3 space-y-4">
        {thread.replies.map((reply) => (
          <Comment key={reply.id} comment={reply} viewer={viewer} />
        ))}
        {replying ? (
          <CommentForm
            label="Write a reply"
            submitLabel="Reply"
            fields={{ parentId: thread.id }}
            onDone={() => setReplying(false)}
            onCancel={() => setReplying(false)}
          />
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setReplying(true)}>
            Reply
          </Button>
        )}
      </div>
    </>
  );
}

function Comment({
  comment,
  viewer,
}: {
  comment: CommentView;
  viewer: Viewer;
}) {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fetcher = useFetcher<ActionResult>();
  const { content } = comment;

  if (!content) {
    return (
      <p className="text-sm italic text-muted-foreground">
        This comment was deleted.
      </p>
    );
  }

  const isAuthor = content.authorId === viewer.currentUserId;

  return (
    <article className="flex gap-3">
      <UserAvatar
        name={content.authorName}
        avatarUrl={content.authorAvatarUrl}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">{content.authorName}</span>
          {content.badge && (
            <span className="rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
              {content.badge}
            </span>
          )}
          <span className="text-muted-foreground">
            {formatDate(comment.createdAt)}
            {comment.edited && " (edited)"}
          </span>
        </div>

        {editing ? (
          <CommentForm
            label="Edit your comment"
            submitLabel="Save"
            intent="comment-edit"
            fields={{ commentId: comment.id }}
            defaultValue={content.body}
            onDone={() => setEditing(false)}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <p className="mt-1 whitespace-pre-wrap break-words text-sm">
            {content.body}
          </p>
        )}

        {!editing && (isAuthor || viewer.canModerate) && (
          <div className="mt-1 flex gap-3 text-xs text-muted-foreground">
            {isAuthor && (
              <button type="button" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
            {confirming ? (
              <fetcher.Form method="post" className="flex gap-3">
                <input type="hidden" name="intent" value="comment-delete" />
                <input type="hidden" name="commentId" value={comment.id} />
                <button
                  type="submit"
                  className="font-medium text-destructive"
                  disabled={fetcher.state !== "idle"}
                >
                  Confirm delete
                </button>
                <button type="button" onClick={() => setConfirming(false)}>
                  Keep
                </button>
              </fetcher.Form>
            ) : (
              <button type="button" onClick={() => setConfirming(true)}>
                Delete
              </button>
            )}
          </div>
        )}
        {fetcher.data?.error && (
          <p className="mt-1 text-sm text-destructive">{fetcher.data.error}</p>
        )}
      </div>
    </article>
  );
}

function CommentForm({
  label,
  submitLabel,
  intent = "comment-create",
  fields = {},
  defaultValue = "",
  onDone,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  intent?: "comment-create" | "comment-edit";
  fields?: Record<string, number>;
  defaultValue?: string;
  onDone?: () => void;
  onCancel?: () => void;
}) {
  const fetcher = useFetcher<ActionResult>();
  const form = useRef<HTMLFormElement>(null);

  // Clear only after the server accepts, so a rejected draft isn't lost
  useEffect(() => {
    if (fetcher.state === "idle" && fetcher.data?.success) {
      form.current?.reset();
      onDone?.();
    }
    // onDone is a new function each render; only a new result should run this
  }, [fetcher.state, fetcher.data]);

  return (
    <fetcher.Form method="post" ref={form} className="mt-2 space-y-2">
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Textarea
        name="body"
        aria-label={label}
        placeholder={label}
        defaultValue={defaultValue}
        maxLength={MAX_COMMENT_LENGTH}
        // The form clears on success, which would discard anything typed now
        readOnly={fetcher.state !== "idle"}
        required
      />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={fetcher.state !== "idle"}>
          {submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
      {fetcher.data?.error && (
        <p className="text-sm text-destructive">{fetcher.data.error}</p>
      )}
    </fetcher.Form>
  );
}

// Fixed locale and time zone, so server and browser render the same text
function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}
