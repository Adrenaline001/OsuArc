import React from "react";
import { useEffect, useState } from "react";
import { BeatmapDetails, DownloadDetails } from "../../../models/api";
import { toast } from "react-toastify";
import { TableHeader } from "../../types/table";
import Table from "../util/Table";
import Button from "../util/Button";

interface PropTypes {
  result: DownloadDetails;
  orderBy?: string;
}

const headers: TableHeader[] = [
  { title: "Artist", key: "Artist" },
  { title: "Title", key: "Title" },
  { title: "Difficulty", key: "Version" },
  { title: "Mapper", key: "Creator" },
];

const pageSize = 25;
export const ResultTable = ({ result }: PropTypes) => {
  const [beatmaps, setBeatmaps] = useState<BeatmapDetails[]>([])
  const [pageNumber, setPageNumber] = useState(1);

  useEffect(() => {
    window.electron.getBeatmapDetails(pageNumber, pageSize).then(res => {
      if (typeof res === "string" || res === undefined) {
        toast.error(res);
        setBeatmaps([])
      } else {
        setBeatmaps(res)
      }
    })
  }, [result, pageNumber])

  return (
    <div className="w-full flex flex-col">
      <div className="overflow-x-auto rounded-xl border border-white/10 bg-white/[0.02]">
        <Table headers={headers} data={beatmaps} className="min-w-full" />
      </div>

      <div className="flex justify-center items-center gap-3 mt-5">
        <Button
          color="ghost"
          onClick={() => setPageNumber(Math.max(1, pageNumber - 1))}
          disabled={pageNumber === 1}
          size="sm"
        >
          ← Prev
        </Button>
        <span className="text-sm text-slate-300 font-medium px-4 py-1.5 rounded-lg bg-white/[0.04] border border-white/10">
          Page {pageNumber} <span className="text-slate-500">of</span> {Math.max(1, Math.ceil(result.beatmaps / pageSize))}
        </span>
        <Button
          color="ghost"
          onClick={() => setPageNumber(pageNumber + 1)}
          disabled={pageNumber >= Math.ceil(result.beatmaps / pageSize)}
          size="sm"
        >
          Next →
        </Button>
      </div>
    </div>
  );
};
