import { useRef, useState } from "react";
import { Upload, Loader2, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { extractPdfLines } from "@/lib/participant-pdf";
import { availabilityIds, matchAvailabilityOrder, parseAvailabilityOrder, type OrderProject } from "@/lib/availability-order";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

export function AvailabilityOrderControls({ rows, scope, pdfPath, onSave }: { rows: OrderProject[]; scope: string; pdfPath: string | null; onSave: (ids: string[], path?: string) => Promise<void> }) {
  const { user } = useAuth();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ file: File; result: ReturnType<typeof matchAvailabilityOrder> } | null>(null);
  const read = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf") || file.size > 50 * 1024 * 1024) { toast.error("50MB 이하 PDF를 첨부해 주세요"); return; }
    setBusy(true);
    try {
      const entries = parseAvailabilityOrder(await extractPdfLines(await file.arrayBuffer()));
      if (!entries.length) throw new Error("사업 순서를 읽지 못했습니다. 글자를 선택할 수 있는 업무여유도 증빙 PDF를 첨부해 주세요.");
      setPreview({ file, result: matchAvailabilityOrder(rows, entries) });
    } catch (e: any) { toast.error(e.message || "PDF를 읽지 못했습니다"); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!user || !preview) return;
    setBusy(true);
    const path = `${user.id}/availability-${crypto.randomUUID()}.pdf`;
    try {
      const { error } = await supabase.storage.from("overlap-documents").upload(path, preview.file, { contentType: "application/pdf" });
      if (error) throw error;
      try { await onSave(availabilityIds(preview.result), path); }
      catch (e) { await supabase.storage.from("overlap-documents").remove([path]); throw e; }
      setPreview(null); toast.success("증빙 PDF 순서를 반영했습니다");
    } catch { toast.error("순서를 저장하지 못했습니다. 다시 시도해 주세요"); }
    finally { setBusy(false); }
  };
  return <>
    <input ref={ref} type="file" accept=".pdf,application/pdf" aria-label="여유도 증빙 PDF" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
    <Button size="sm" variant="outline" disabled={busy || !rows.length} onClick={() => ref.current?.click()}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />}여유도 증빙 PDF 첨부</Button>
    {pdfPath && <Button size="sm" variant="outline" onClick={async () => {
      const { data, error } = await supabase.storage.from("overlap-documents").download(pdfPath);
      if (error || !data) { toast.error("첨부 PDF 다운로드 실패"); return; }
      const url = URL.createObjectURL(data); const a = document.createElement("a"); a.href = url; a.download = "여유도_순서증빙.pdf"; a.click(); URL.revokeObjectURL(url);
    }}><Download className="mr-1 h-4 w-4" />순서 증빙 PDF</Button>}
    <Dialog open={!!preview} onOpenChange={v => { if (!v && !busy) setPreview(null); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader><DialogTitle>여유도 PDF 순서 반영 확인</DialogTitle></DialogHeader>
        {preview && <div className="overflow-y-auto space-y-3 text-sm">
          <p>적용 대상: {scope === "__all__" ? "전체" : scope} · PDF {preview.result.matches.length + preview.result.unmatched.length}건 · 일치 {preview.result.matches.length}건</p>
          <p className="text-muted-foreground">일치 사업을 PDF 순서로 배치합니다. PDF에서 못 찾은 등록 사업은 하단에 배치합니다. PDF에만 있는 사업은 새 사업으로 추가하지 않습니다.</p>
          {preview.result.matches.map(({ row, entry }) => <div key={row.id} className="border-b pb-2">{entry.order}. {row.project_name} <span className="text-muted-foreground">({entry.page}쪽)</span></div>)}
          {!!preview.result.unmatched.length && <section><h3 className="font-medium">등록 사업과 연결되지 않은 PDF 항목</h3>{preview.result.unmatched.map(e => <p key={e.order} className="text-muted-foreground">{e.order}. {e.project}</p>)}</section>}
          {!!preview.result.bottom.length && <section><h3 className="font-medium">하단 배치</h3>{preview.result.bottom.map(r => <p key={r.id}>{r.project_name}</p>)}</section>}
        </div>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>취소</Button><Button disabled={busy || !preview?.result.matches.length} onClick={save}>PDF 순서 반영</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}