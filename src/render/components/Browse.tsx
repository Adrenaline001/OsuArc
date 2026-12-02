import Button from "../components/util/Button";
import React from "react";
import { toast } from "react-toastify";

interface PropTypes {
  path: string
  update: (path: string) => void
  disabled?: boolean
  className?: string
}

export const Browse = ({ path, update, disabled, className }: PropTypes) => {
  const browse = async () => {
    if (disabled) return;
    const res = await window.electron.browse();
    if (!res.canceled) {
      const next = res.filePaths[0]
      toast.success(`Path updated!`)
      update(next);
    }
  };

  const browseButton = className ? (
    <button type="button" onClick={() => browse()} disabled={disabled} className={className}>Browse</button>
  ) : (
    <Button color="blue" onClick={() => browse()} size="sm" disabled={disabled}>Browse</Button>
  );

  return (
    <div className="flex items-center gap-3 w-full">
      <input
        aria-label="Selected folder path"
        value={path}
        disabled={true}
        className="flex-1 min-w-0"
      />
      {browseButton}
    </div>
  )
}
