import React from "react"
import { TInputItemProps } from "./InputItem";
import { TInputItemMinMax } from "../../../../models/simple";
import { NumericInput } from "../../util/NumericInput";

export const MinMaxInput: React.FC<TInputItemProps<TInputItemMinMax>> = ({ label, value, onChange, step }) => {
  const updateValue = (number: number, index: number) => {
    const newValues = [...value]
    newValues[index] = Number.isNaN(number) ? -1 : number
    onChange(newValues)
  }

  const convertValue = (number: number) => {
    if (number === -1) return NaN
    return number
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 w-full py-1.5">
      <span className="min-w-[8rem] text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <div className="flex items-center gap-2">
        <NumericInput
          placeholder="Min"
          step={step}
          className="!py-1.5 !px-2 w-24 text-sm"
          value={convertValue(value[0])}
          onChange={(v) => updateValue(v, 0)}
        />
        <span className="text-xs text-gray-400">to</span>
        <NumericInput
          placeholder="Max"
          step={step}
          className="!py-1.5 !px-2 w-24 text-sm"
          value={convertValue(value[1])}
          onChange={(v) => updateValue(v, 1)}
        />
      </div>
    </div>
  )
}
