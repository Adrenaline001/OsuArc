import React from "react"
import Slider from 'rc-slider'
import 'rc-slider/assets/index.css';
import { Input } from "../../util/Input";
import is_number from "is-number";
import { TInputItemSlider } from "../../../../models/simple";
import { TInputItemProps } from "./InputItem";

// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const createSliderWithTooltip = Slider.createSliderWithTooltip;
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call
const Range = createSliderWithTooltip(Slider.Range);

export const SliderInput: React.FC<TInputItemProps<TInputItemSlider>> = ({ label, value, onChange, min, max, step }) => {
  const updateValue = (newValue: string, index: number) => {
    // todo handle x.
    if (is_number(newValue)) {
      const number = parseFloat(newValue)
      if (number > max || number < min) return
      const newValues = [number, value[1-index]]
      if (index === 1) newValues.reverse()
      onChange(newValues)
    }
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 w-full py-1.5">
      <span className="min-w-[8rem] text-sm font-medium text-gray-700 dark:text-gray-300">{label}</span>
      <div className="flex items-center gap-3 w-full sm:max-w-md">
        <div className="w-20 shrink-0">
          <Input
            className="!py-1.5 !px-2 text-sm text-center"
            value={value[0].toString()}
            onChange={(v) => updateValue(v, 0)}
          />
        </div>
        <div className="flex-1 px-1">
          <Range
            value={value}
            onChange={onChange}
            min={min}
            max={max}
            step={step}
          />
        </div>
        <div className="w-20 shrink-0">
          <Input
            className="!py-1.5 !px-2 text-sm text-center"
            value={value[1].toString()}
            onChange={(v) => updateValue(v, 1)}
          />
        </div>
      </div>
    </div>
  )
}
