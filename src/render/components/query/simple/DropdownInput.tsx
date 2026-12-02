import React from "react"
import Select from "react-select";
import { TInputItemDropdown } from "../../../../models/simple";
import { TInputItemProps } from "./InputItem";
import WarningIcon from '@mui/icons-material/Warning'

export const DropdownInput: React.FC<TInputItemProps<TInputItemDropdown>> = ({ label, value, onChange, defaultValue, options, warning }) => {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 w-full py-1.5">
      <span className="min-w-[8rem] text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <div className="flex items-center gap-2 min-w-0">
        <Select
          className="w-full sm:w-44 my-react-select-container"
          classNamePrefix="my-react-select"
          options={options}
          value={value.option}
          onChange={(e) => onChange(e ? { ...value, option: e } : defaultValue)}
        />
        {warning && value.option.value === defaultValue.option.value && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 dark:text-amber-400 whitespace-nowrap">
            <WarningIcon style={{ fontSize: 14 }} />
            <span className="hidden lg:inline">{warning}</span>
          </div>
        )}
      </div>
    </div>
  )
}
