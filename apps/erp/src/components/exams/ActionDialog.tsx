"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@nkps/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nkps/shared/components/ui/dialog";
import { Input } from "@nkps/shared/components/ui/input";
import { Label } from "@nkps/shared/components/ui/label";
import { HoldButton } from "@nkps/shared/components/ui/hold-button";

export interface ActionRequest {
  title: string;
  description: React.ReactNode;
  confirmLabel: string;
  /** Ask for a reason, and don't let the action through without one. */
  reasonPlaceholder?: string;
  destructive?: boolean;
  /** Cannot be undone: the button is held instead of clicked. */
  hold?: boolean;
  /** Return false to keep the dialog open (the action failed, and the reason
   *  that was typed should survive a retry). */
  run: (reason: string) => void | boolean | Promise<void | boolean>;
}

/** One "are you sure" for the exam screens, with an optional required reason. */
export function ActionDialog({
  request,
  onChange,
}: {
  request: ActionRequest | null;
  onChange: React.Dispatch<React.SetStateAction<ActionRequest | null>>;
}) {
  return (
    <Dialog open={request !== null} onOpenChange={(o) => !o && onChange(null)}>
      <DialogContent className="sm:max-w-md">
        {request && (
          // Keyed so a follow-up question starts with an empty reason.
          <ActionBody key={request.title} request={request} onChange={onChange} />
        )}
      </DialogContent>
    </Dialog>
  );
}

function ActionBody({
  request,
  onChange,
}: {
  request: ActionRequest;
  onChange: React.Dispatch<React.SetStateAction<ActionRequest | null>>;
}) {
  const [reason, setReason] = useState("");
  const [running, setRunning] = useState(false);
  const needsReason = request.reasonPlaceholder !== undefined;
  // Typing a reason is already a deliberate step.
  const mustHold = Boolean(request.hold) && !needsReason;

  async function confirm() {
    setRunning(true);
    try {
      const result = await request.run(reason.trim());
      // The action may have opened a follow-up question; leave that one up.
      if (result !== false) {
        onChange((current) => (current === request ? null : current));
      }
    } finally {
      setRunning(false);
    }
  }

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        // Enter submits a form whatever its buttons are. It must not skip the hold.
        if (!mustHold) void confirm();
      }}
    >
      <DialogHeader>
        <DialogTitle>{request.title}</DialogTitle>
        <DialogDescription>{request.description}</DialogDescription>
      </DialogHeader>
      {needsReason && (
        <div className="space-y-2">
          <Label htmlFor="action-reason">Reason</Label>
          <Input
            id="action-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={request.reasonPlaceholder}
            autoFocus
          />
        </div>
      )}
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={() => onChange(null)}
          disabled={running}
        >
          Cancel
        </Button>
        {mustHold ? (
          <HoldButton onConfirm={() => void confirm()} disabled={running}>
            {running && (
              <Loader2 className="mr-2 inline-block h-4 w-4 animate-spin" />
            )}
            {request.confirmLabel}
          </HoldButton>
        ) : (
          <Button
            type="submit"
            disabled={running || (needsReason && !reason.trim())}
            className={
              request.destructive
                ? "bg-red-600 text-white hover:bg-red-700"
                : "bg-navy-900 text-white hover:bg-navy-900/90"
            }
          >
            {running && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {request.confirmLabel}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}
