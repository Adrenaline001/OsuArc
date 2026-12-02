import React from "react"
import { TInputItemSwitch } from "../../../../models/simple";
import { TInputItemProps } from "./InputItem";
import Button from "../../util/Button";
import classNames from "classnames"

export const SwitchInput: React.FC<TInputItemProps<TInputItemSwitch>> = ({ label, value, onChange }) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 w-full py-1.5">
      <span className="min-w-[8rem] text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <div className="inline-flex items-center p-0.5 rounded-lg bg-gray-100 dark:bg-monokai-light/70 border border-gray-200 dark:border-monokai-border">
        <SwitchButton text="Yes" onChange={onChange} target={true} value={value} />
        <SwitchButton text="No" onChange={onChange} target={false} value={value} />
      </div>
    </div>
  );
};

const SwitchButton = ({ text, onChange, target, value }: {
  text: string;
  onChange: (bool: boolean | undefined) => void;
  target: boolean;
  value: boolean | undefined;
}) => {
  const active = value === target;
  return (
    <button
      type="button"
      onClick={() => onChange(active ? undefined : target)}
      className={classNames(
        "px-3 py-1.5 rounded-md text-xs font-medium transition-all duration-150 min-w-[3rem]",
        active
          ? "bg-blue-600 text-white shadow-sm"
          : "text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200"
      )}
    >
      {text}
    </button>
  );
};
