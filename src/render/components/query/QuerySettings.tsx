import isNumber from "is-number";
import React from "react";
import Switch from "react-switch";
import Select from "react-select";
import { QueryOrder } from "../../../models/api";
import { NumericInput } from "../util/NumericInput";

interface PropTypes {
  limit: number | undefined;
  updateLimit: (n: number | undefined) => void;
  order: QueryOrder | undefined;
  updateOrder: (order: QueryOrder | undefined) => void;
}

const orderOptions = [
  { value: "approvedDate", label: "Approved Date" },
  { value: "bpm", label: "BPM" },
  { value: "stars", label: "Star Rating" },
  { value: "favouriteCount", label: "Favorite Count" },
  { value: "passCount", label: "Pass Count" },
  { value: "playCount", label: "Play Count" },
  { value: "maxCombo", label: "Max Combo" },
  { value: "hitLength", label: "Hit Length" },
  { value: "totalLength", label: "Total Length" },
  { value: "lastUpdate", label: "Last Update Date" },
  { value: "hp", label: "HP" },
  { value: "cs", label: "CS" },
  { value: "od", label: "OD" },
  { value: "ar", label: "AR" },
  { value: "size", label: "File Size" },
  { value: "id", label: "Beatmap Id" },
  { value: "setId", label: "Beatmap Set Id" },
];

const directionOptions = [
  { value: "DESC", label: "High to Low" },
  { value: "ASC", label: "Low to High" },
]

const defaultLimit = 10;
const defaultOrder = {
  by: "approvedDate",
  direction: "DESC"
}

export const QuerySettings = ({ limit, updateLimit, order, updateOrder }: PropTypes) => {
  const enable = (enabled: boolean) => {
    if (enabled) {
      updateLimit(defaultLimit);
      updateOrder(defaultOrder);
    } else {
      updateLimit(undefined);
      updateOrder(undefined);
    }
  };

  return (
    <div className="space-y-5">
      <div className="p-4 bg-white/[0.03] rounded-2xl border border-white/10">
        <div className="flex items-center justify-between">
          <div>
            <label className="text-sm font-semibold text-slate-200">Query Limit</label>
            <p className="text-xs text-slate-500 mt-0.5">Limit the number of results returned.</p>
          </div>
          <Switch
            aria-label="Enable query limit"
            onChange={(enabled) => enable(enabled)}
            checked={limit !== undefined}
            onColor="rgb(var(--accent-500))"
            offColor="#334155"
            uncheckedIcon={false}
            checkedIcon={false}
            height={24}
            width={46}
            handleDiameter={18}
          />
        </div>
      </div>

      {limit && (
        <div className="space-y-4 p-4 bg-white/[0.02] rounded-2xl border border-white/10">
          <div className="flex items-center gap-4">
            <label className="w-40 text-sm font-medium text-slate-300">Limit</label>
            <NumericInput
              className="w-48"
              value={limit}
              onChange={(n) => updateLimit(Math.max(1, n || 1))}
              step={1}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <label className="w-40 text-sm font-medium text-slate-300">Order by</label>
            <div className="flex-1">
              <Select
                menuPlacement="top"
                className="w-full my-react-select-container"
                classNamePrefix="my-react-select"
                options={orderOptions}
                value={orderOptions.find(item => order?.by === item.value)}
                onChange={(e) => e && order && updateOrder({ ...order, by: e.value })}
              />
            </div>
            <div className="sm:w-48">
              <Select
                menuPlacement="top"
                className="w-full my-react-select-container"
                classNamePrefix="my-react-select"
                options={directionOptions}
                value={directionOptions.find(item => order?.direction === item.value)}
                onChange={(e) => e && order && updateOrder({ ...order, direction: e.value })}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
