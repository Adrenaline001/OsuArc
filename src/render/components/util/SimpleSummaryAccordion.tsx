import { Accordion, AccordionDetails, AccordionSummary } from "@mui/material"
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import React from "react";

interface Props {
  title: string
  expanded?: true
}

let accordionId = 0;

export const SimpleSummaryAccordion: React.FC<Props>= ({ title, expanded, children }) => {
  const [panelId] = React.useState(() => `bbd-accordion-${++accordionId}`);
  return (
    <Accordion
      defaultExpanded={expanded}
      disableGutters
      elevation={0}
      sx={{
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.1)",
        borderRadius: "16px !important",
        color: "#e2e8f0",
        "&:before": { display: "none" },
        overflow: "hidden",
      }}
    >
      <AccordionSummary
        expandIcon={<ExpandMoreIcon sx={{ color: "#67e8f9" }} />}
        aria-controls={`${panelId}-content`}
        id={`${panelId}-header`}
        sx={{ "& .MuiAccordionSummary-content": { margin: "12px 0" } }}
      >
        <span className="text-white font-semibold text-lg">{title}</span>
      </AccordionSummary>
      <AccordionDetails sx={{ borderTop: "1px solid rgba(255,255,255,0.08)", padding: "20px" }}>
        {children}
      </AccordionDetails>
    </Accordion>
  )
}
