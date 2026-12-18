import { cloneDeep } from "lodash"
import React, { useEffect, useState } from "react"
import { Group, Node } from "../../../models/filter"
import {
  sections,
  InputType,
  TInputItem,
  Section,
  keyMap,
  getValue,
  convertTreeToSimpleMode,
  treeIsCompatibleWithSimpleMode,
  convertTreeToText,
  getType,
  DropdownValue,
  textAliasMap,
  valueMap,
  aboveSection
} from "../../../models/simple"
import InputItem from "./simple/InputItem"
import { nanoid } from 'nanoid'
import { Input } from "../util/Input"
import classNames from "classnames"
import TuneIcon from "@mui/icons-material/Tune";
import LibraryMusicIcon from "@mui/icons-material/LibraryMusic";
import InfoIcon from "@mui/icons-material/Info";
import AutoAwesomeIcon from "@mui/icons-material/AutoAwesome";

interface PropTypes {
  tree: Node
  updateTree: (group: Group) => void
}

type Value = string | boolean | number[] | DropdownValue | undefined

const sectionMeta: Record<string, { icon: React.ReactNode; desc: string }> = {
  "Difficulty Info": { icon: <TuneIcon fontSize="small" />, desc: "Stars, BPM, CS/AR/HP/OD" },
  "Beatmap Info": { icon: <LibraryMusicIcon fontSize="small" />, desc: "Artist, title, mapper, length" },
  "Metadata": { icon: <InfoIcon fontSize="small" />, desc: "Genre, language, plays, tags" },
  "Special": { icon: <AutoAwesomeIcon fontSize="small" />, desc: "Archetypes and map types" },
};

export const SimpleFilter: React.FC<PropTypes> = ({ tree, updateTree }) => {
  const [section, setSection] = useState<Section>(sections[0])
  const [textInput, setTextInput] = useState(convertTreeToText(tree))

  useEffect(() => {
    if (tree.group && !treeIsCompatibleWithSimpleMode(tree.group)) {
      const newTree = convertTreeToSimpleMode(tree.group)
      updateTree(newTree)
    }
  }, [])

  const handleChange = (value: Value, item: TInputItem) => {
    const currentValue = getValue(tree, item)

    switch (item.type) {
      case InputType.SLIDER:
      case InputType.MIN_MAX:
        const [newMin, newMax] = value as number[]
        const [currentMin, currentMax] = currentValue as number[]
        const [defaultMin, defaultMax] = item.defaultValue

        if (newMin >= 0 && newMin !== currentMin) updateValuePair(item.key, ">=", newMin.toString())
        if (newMax >= 0 && newMax !== currentMax) updateValuePair(item.key, "<=", newMax.toString())

        if (newMin === defaultMin && newMin !== currentMin) removeRule(item, ">")
        if (newMax === defaultMax && newMax !== currentMax) removeRule(item, "<")
        break
      case InputType.TEXT:
        const string = value as string
        if (!string) {
          removeRule(item, "like")
          break
        }

        if (string !== (currentValue as string)) updateValuePair(item.key, "like", string)
        break
      case InputType.DROPDOWN:
        const { option, not } = value as DropdownValue
        const { option: currentOption, not: currentNot } = currentValue as DropdownValue
        if (option.value !== currentOption.value || not != currentNot) {
          updateValuePair(item.key, not ? "!=" : "=", option.value)
        }

        if (!not && option.value === item.defaultValue.option.value) {
          removeRule(item, "=")
        }

        break
      case InputType.SWITCH:
        const boolean = value as boolean | undefined
        const operator = boolean ? "=" : "!="

        if (boolean === undefined) removeRule(item, "=");
        else updateValuePair(item.category, operator, item.key)
        break
    }
  }

  const updateValuePair = (type: string, symbol: string, value: string, state?: Node) => {
    const clone = cloneDeep(state ? state : tree)
    if (!clone.group) return

    const realKey = keyMap.get(type.toLowerCase())
    if (!realKey) return clone

    const realValue = valueMap.get(value) ?? value

    const children = clone.group.children.filter(child => {
      if (realKey === "Special") {
        if (child?.rule?.value !== realValue) return true
        if (symbol === "=" && child?.rule?.operator === "!=") return false
        if (symbol === "!=" && child?.rule?.operator === "=") return false
      }

      if (type !== child?.rule?.field) return true
      if (symbol === ">=" && child?.rule?.operator === ">") return false
      if (symbol === "<=" && child?.rule?.operator === "<") return false
      return true;
    })

    clone.group.children = children
    updateTree(clone.group)

    for (const child of children) {
      const rule = child.rule
      if (!rule) continue
      if (rule.field === "Special") continue

      if (rule.field === realKey && rule.operator === symbol) {
        if (rule.value === realValue) return clone
        rule.value = realValue
        setTextInput(convertTreeToText(clone))
        updateTree(clone.group)
        return clone
      }
    }

    if (realKey === "Special" && children.some(child => child.rule?.value.toLowerCase() === value.toLowerCase())) return clone

    const newRule: Node = { id: nanoid(), rule: { field: realKey, value: realValue, operator: symbol, type: getType(realKey) } }
    clone.group.children.push(newRule)
    updateTree(clone.group)
    setTextInput(convertTreeToText(clone))
    return clone
  }

  const removeRule = (item: TInputItem, operator: string) => {
    console.log(item, operator)
    const clone = cloneDeep(tree)
    if (!clone.group) return
    clone.group.children = clone.group.children.filter(child => {
      if (item.type === "switch") return item.key !== child?.rule?.value
      return item.key !== child?.rule?.field || !child?.rule?.operator.includes(operator)
    })
    updateTree(clone.group)
    setTextInput(convertTreeToText(clone))
  }

  const handleTextChange = (text: string) => {
    const terms = text.toLowerCase().split(" ")
    const contents: { type: string, symbol: string, value: string }[] = []
    let state: Node | undefined = cloneDeep(tree)

    for (const term of terms) {
      if (term.match(/^\w*(<|<=|>|>=|==|=|!=)\d+\.?\d*$/g)) { // numeric
        const type = (term.match(/^\w+/g) ?? ["stars"])[0] // gets the word before operator
        const symbol = (term.match(/(<=|<|>=|>|==|=|!=)/g) ?? ">=")[0] // gets operator
        const value = (term.match(/\d+\.?\d*$/g) ?? ["0"])[0] // gets number after operator
        contents.push({ type, symbol, value })
        state = updateValuePair(type, symbol, value, state)
      } else if (term.match(/^\w*(==|=|!=)\w+$/g)) { // text
        const type = (term.match(/^\w+/g) ?? ["status"])[0] // gets the word before operator
        const symbol = (term.match(/(==|=|!=)/g) ?? ["="])[0] // gets operator
        const value = (term.match(/\w+$/g) ?? ["r"])[0] // gets word after operator
        const aliasedType = textAliasMap.get(type) ?? type
        const aliasedValue = textAliasMap.get(value) ?? value
        contents.push({ type: aliasedType, symbol, value: aliasedValue })
        state = updateValuePair(aliasedType, symbol, aliasedValue, state)
      }
    }

    if (!state || !state.group) return
    const children = state.group.children.filter(child => {
      for (const content of contents) {
        const rule = child.rule
        if (!rule) return true
        if (
          rule.field.toLowerCase() === content.type.toLowerCase() &&
          rule.operator === content.symbol &&
          rule.value.toLowerCase() === content.value.toLowerCase()
        ) return true
      }

      return false
    }) ?? []

    setTextInput(text)
    updateTree({
      ...state.group,
      children
    })
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="p-5 rounded-2xl border border-cyan-400/15 bg-gradient-to-r from-cyan-500/10 to-blue-500/5">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="font-semibold text-white">Game Mode & Status</h3>
            <p className="text-xs text-slate-400">Set these first — they narrow results the most</p>
          </div>
          <span className="text-[11px] px-2.5 py-1 rounded-full bg-cyan-400/10 border border-cyan-400/20 text-cyan-300 font-semibold">Essential</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {aboveSection.items.map(item => (
            <div key={item.key} className="bg-black/20 rounded-xl border border-white/10 px-3 py-2.5">
              <InputItem {...item} onChange={(value) => handleChange(value, item)} value={getValue(tree, item)} />
            </div>
          ))}
        </div>
      </div>

      <div className="p-5 bg-white/[0.03] rounded-2xl border border-white/10">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-500 flex items-center justify-center text-[#041018] text-sm shadow-[0_0_16px_rgb(var(--accent-500)/.25)]">🔍</div>
          <div>
            <h3 className="font-semibold text-white">Quick Search</h3>
            <p className="text-xs text-slate-400">Type osu! terms like <code className="bg-white/10 text-cyan-200 px-1.5 py-0.5 rounded">cs&gt;5 ar=8 status=ranked</code></p>
          </div>
        </div>
        <Input
          placeholder="e.g. stars>=6 length&lt;240 bpm>=180"
          value={textInput}
          onChange={(t) => handleTextChange(t)}
        />
      </div>

      <div className="bg-white/[0.03] rounded-2xl border border-white/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="mb-3">
            <span className="text-xs font-semibold text-cyan-300/80 uppercase tracking-wider">Filter Category</span>
            <p className="text-xs text-slate-500 mt-0.5">Choose a category to edit its filters</p>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {sections.map(item => {
              const meta = sectionMeta[item.title];
              const active = section.title === item.title;
              return (
                <button
                  key={item.title}
                  type="button"
                  className={classNames(
                    "flex items-start gap-3 p-3 rounded-xl border text-left transition-all duration-200",
                    active
                      ? "bg-cyan-400/10 border-cyan-400/25 shadow-[0_0_20px_rgb(var(--accent-500)/.06)]"
                      : "bg-white/[0.02] border-white/10 hover:border-cyan-400/20 hover:bg-white/[0.04]"
                  )}
                  onClick={() => setSection(item)}
                >
                  <span className={classNames("mt-0.5 inline-flex p-1.5 rounded-lg", active ? "bg-cyan-400 text-[#041018]" : "bg-white/10 text-slate-400")}>
                    {meta?.icon}
                  </span>
                  <span className="min-w-0">
                    <span className={classNames("block text-sm font-medium", active ? "text-cyan-200" : "text-slate-200")}>{item.title}</span>
                    <span className="block text-[11px] text-slate-500 leading-snug">{meta?.desc}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="p-5 space-y-1">
          <div className="mb-3 pb-3 border-b border-white/10 flex items-center gap-2 text-sm text-slate-300">
            <span className="inline-flex p-1 rounded bg-cyan-400/10 text-cyan-300">{sectionMeta[section.title]?.icon}</span>
            <span className="font-medium text-white">{section.title}</span>
            <span className="text-slate-500">— {sectionMeta[section.title]?.desc}</span>
          </div>
          {section.items.map(item => (
            <InputItem {...item} key={`${item.key}-${item.label}`} onChange={(value) => handleChange(value, item)} value={getValue(tree, item)} />
          ))}
        </div>
      </div>
    </div>
  )
}
