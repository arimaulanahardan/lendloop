"use client";

import { useState } from "react";
import { CATEGORIES, CONDITIONS, LIMITS } from "@convex/lib/content";
import { Button, Card, ErrorNote, Field, inputClass } from "@/components/ui";
import { readableError } from "@/lib/errors";
import { useCreateTool } from "@/lib/queries";

/**
 * Putting a tool on the board.
 *
 * The dropdowns are built from the same lists the backend validates against
 * (convex/lib/content.ts), so the form cannot offer a category the mutation
 * would then reject.
 */
export function ToolForm() {
  const createTool = useCreateTool();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [condition, setCondition] = useState<string>(CONDITIONS[1]);
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function reset() {
    setName("");
    setCategory(CATEGORIES[0]);
    setCondition(CONDITIONS[1]);
    setDescription("");
    setError(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await createTool({ name, category, condition, description });
      reset();
      setOpen(false);
    } catch (caught) {
      setError(readableError(caught));
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <Button onClick={() => setOpen(true)}>List a tool</Button>
    );
  }

  return (
    <Card>
      <form onSubmit={submit} className="grid gap-3">
        <Field label="What is it">
          <input
            required
            value={name}
            maxLength={LIMITS.name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Cordless drill"
            className={inputClass}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Category">
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className={inputClass}
            >
              {CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Condition">
            <select
              value={condition}
              onChange={(event) => setCondition(event.target.value)}
              className={inputClass}
            >
              {CONDITIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field
          label="Anything a borrower should know"
          hint={`Optional. ${description.length} of ${LIMITS.description} characters.`}
        >
          <textarea
            rows={3}
            value={description}
            maxLength={LIMITS.description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Two batteries, charger included. Please return it charged."
            className={inputClass}
          />
        </Field>

        {error !== null && <ErrorNote>{error}</ErrorNote>}

        <div className="flex gap-2">
          <Button type="submit" disabled={saving}>
            {saving ? "Saving" : "Put it on the board"}
          </Button>
          <Button
            type="button"
            variant="quiet"
            onClick={() => {
              reset();
              setOpen(false);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}
