import React, { useState, useEffect, useRef, useCallback } from "react";

interface TagEditorProps {
  fileId: number;
  initialTags: string[];
  token: string;
  onUpdate: (tags: string[]) => void;
}

type SaveStatus = "idle" | "saving" | "saved";

const MAX_TAGS = 10;
const MAX_TAG_LENGTH = 30;

export default function TagEditor({
  fileId,
  initialTags,
  token,
  onUpdate,
}: TagEditorProps) {
  const [tags, setTags] = useState<string[]>(initialTags);
  const [input, setInput] = useState("");
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [validationError, setValidationError] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // ── Sync save with 600ms debounce ────────────────────────────────────────

  const saveTags = useCallback(
    async (newTags: string[]) => {
      setSaveStatus("saving");
      try {
        const res = await fetch(`/api/files/${fileId}/tag`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ tags: newTags }),
        });
        if (!res.ok) throw new Error("Save failed");
        onUpdate(newTags);
        setSaveStatus("saved");
        // Reset to idle after 2s
        setTimeout(() => setSaveStatus("idle"), 2000);
      } catch {
        setSaveStatus("idle");
      }
    },
    [fileId, token, onUpdate]
  );

  const scheduleSave = useCallback(
    (newTags: string[]) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => saveTags(newTags), 600);
    },
    [saveTags]
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  // ── Tag manipulation ──────────────────────────────────────────────────────

  const addTag = (raw: string) => {
    const value = raw.trim().replace(/,$/, "").trim();
    if (!value) return;

    if (value.length > MAX_TAG_LENGTH) {
      setValidationError(`Tags must be ${MAX_TAG_LENGTH} characters or fewer`);
      return;
    }
    if (tags.length >= MAX_TAGS) {
      setValidationError(`Maximum ${MAX_TAGS} tags allowed`);
      return;
    }
    if (tags.includes(value)) {
      setInput("");
      return;
    }

    setValidationError(null);
    const newTags = [...tags, value];
    setTags(newTags);
    setInput("");
    scheduleSave(newTags);
  };

  const removeTag = (index: number) => {
    setValidationError(null);
    const newTags = tags.filter((_, i) => i !== index);
    setTags(newTags);
    scheduleSave(newTags);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addTag(input);
    } else if (e.key === "Backspace" && input === "" && tags.length > 0) {
      removeTag(tags.length - 1);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    // Auto-add on comma typed mid-word
    if (value.endsWith(",")) {
      addTag(value);
    } else {
      setInput(value);
      if (validationError) setValidationError(null);
    }
  };

  return (
    <div className="space-y-1.5">
      {/* Tag pills + input */}
      <div
        className="flex flex-wrap gap-1.5 min-h-[36px] rounded-lg border border-border bg-muted/20 px-2 py-1.5 cursor-text"
        onClick={() => inputRef.current?.focus()}
      >
        {tags.map((tag, i) => (
          <span
            key={i}
            className="inline-flex items-center gap-1 text-xs bg-primary/10 text-primary px-2 py-0.5 rounded-full"
          >
            {tag}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                removeTag(i);
              }}
              className="hover:text-primary/60 transition-colors leading-none"
              aria-label={`Remove ${tag}`}
            >
              ×
            </button>
          </span>
        ))}

        {tags.length < MAX_TAGS && (
          <input
            ref={inputRef}
            value={input}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            onBlur={() => { if (input.trim()) addTag(input); }}
            placeholder={tags.length === 0 ? "Add tags…" : ""}
            className="text-xs bg-transparent outline-none flex-1 min-w-[80px] placeholder:text-muted-foreground"
          />
        )}
      </div>

      {/* Validation error + save status row */}
      <div className="flex items-center justify-between px-0.5 h-4">
        {validationError ? (
          <p className="text-xs text-destructive">{validationError}</p>
        ) : (
          <span />
        )}
        {saveStatus === "saving" && (
          <span className="text-xs text-muted-foreground animate-pulse">Saving…</span>
        )}
        {saveStatus === "saved" && (
          <span className="text-xs text-primary">✓ Saved</span>
        )}
      </div>

      <p className="text-[11px] text-muted-foreground px-0.5">
        Press Enter or comma to add · Backspace to remove last tag
        {tags.length > 0 && ` · ${tags.length} / ${MAX_TAGS}`}
      </p>
    </div>
  );
}
