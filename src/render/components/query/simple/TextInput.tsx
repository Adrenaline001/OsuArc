import React from "react"
import { Input } from "../../util/Input";
import { TInputItemText } from "../../../../models/simple";
import { TInputItemProps } from "./InputItem";

export const TextInput: React.FC<TInputItemProps<TInputItemText>> = ({ label, value, onChange, defaultValue }) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 w-full py-1.5">
      <span className="min-w-[8rem] text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <div className="w-full sm:max-w-xs">
        <Input
          className="!py-1.5 !px-3 text-sm"
          value={value}
          onChange={onChange}
        />
      </div>
    </div>
  )
}
