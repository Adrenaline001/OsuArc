import React, { useCallback } from "react"
import { QueryGroup } from "./advanced/QueryGroup"
import { Group, Node } from "../../../models/filter";
import { ShareFilter } from "./ShareFilter";

interface PropTypes {
  tree: Node
  updateTree: (group: Group) => void
}

export const AdvancedFilter: React.FC<PropTypes> = ({ tree, updateTree }) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 p-5 rounded-2xl border border-purple-400/20 bg-purple-500/10">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-400 to-fuchsia-500 flex items-center justify-center text-white text-sm shadow-[0_0_16px_rgb(var(--accent-500)/.25)]">⚙</div>
          <div>
            <h3 className="font-semibold text-white">Advanced Query Builder</h3>
            <p className="text-xs text-slate-400">Nest groups, use OR/NOT, and build precise rules</p>
          </div>
        </div>
        <ShareFilter tree={tree} updateTree={updateTree} />
      </div>
      {tree.group && (
        <QueryGroup
          group={tree.group}
          id={tree.id}
          updateParent={(child) => updateTree(child)}
        />
      )}
    </div>
  )
}
