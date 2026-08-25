import type { ReactNode } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function DataTable({
  title,
  columns,
  rows,
  note,
}: {
  title: string;
  columns: string[];
  rows: ReactNode[][];
  /** Short note under the title, for what the table doesn t say on its own. */
  note?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {note ? <p className="text-sm leading-relaxed text-muted-foreground">{note}</p> : null}
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              {columns.map((c, i) => (
                <th key={c} className={`py-2 pr-4 font-normal ${i > 0 ? "text-right" : ""}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => (
              <tr key={ri} className="border-b last:border-0 hover:bg-muted/50">
                {r.map((cell, ci) => (
                  <td
                    key={ci}
                    className={`py-2 pr-4 ${ci > 0 ? "text-right tabular-nums" : "max-w-72 truncate"}`}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}
