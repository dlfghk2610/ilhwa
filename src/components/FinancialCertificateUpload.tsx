import { useRef, useState } from "react";
import { Upload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { extractPdfLines } from "@/lib/participant-pdf";
import { matchFinancialProjects, parseFinancialCertificate } from "@/lib/financial-certificate";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

type Project = { id: string; project_name: string; start_date: string | null };
export function FinancialCertificateUpload({ rows, onSaved }: { rows: Project[]; onSaved: () => void }) {
  const { user } = useAuth();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ file: File; result: ReturnType<typeof matchFinancialProjects<Project>> } | null>(null);
  const read = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".pdf") || file.size > 50 * 1024 * 1024) { toast.error("50MB 이하 PDF를 첨부해 주세요"); return; }
    setBusy(true);
    try {
      const entries = parseFinancialCertificate(await extractPdfLines(await file.arrayBuffer()));
      if (!entries.length) { toast.error("계약보증 내역을 찾지 못했습니다. 글자를 선택할 수 있는 발급 현황 PDF를 첨부해 주세요."); return; }
      setPreview({ file, result: matchFinancialProjects(rows, entries) });
    } catch { toast.error("PDF를 읽지 못했습니다. 파일을 확인해 주세요."); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!user || !preview) return;
    setBusy(true);
    const path = `${user.id}/financial-${crypto.randomUUID()}.pdf`;
    try {
      const upload = await supabase.storage.from("overlap-documents").upload(path, preview.file, { contentType: "application/pdf" });
      if (upload.error) throw upload.error;
      const { error } = await supabase.rpc("apply_overlap_financial_certificate", { pdf_path: path, entries: preview.result.matches.map(({ row, entry }) => ({ id: row.id, ord: entry.order, start_date: entry.start, end_date: entry.end, issue_date: entry.issued || null })) });
      if (error) { await supabase.storage.from("overlap-documents").remove([path]); throw error; }
      toast.success(`${preview.result.matches.length}개 사업 반영 완료 · PDF에 없는 사업 ${preview.result.bottom.length}개는 맨 아래에 배치했습니다`);
      setPreview(null); onSaved();
    } catch { toast.error("저장하지 못했습니다. 다시 시도해 주세요."); }
    finally { setBusy(false); }
  };
  return <>
    <input ref={ref} type="file" accept="application/pdf,.pdf" aria-label="금융거래확인원 PDF" className="hidden" onChange={e => { const file = e.target.files?.[0]; if (file) void read(file); e.target.value = ""; }} />
    <Button size="sm" variant="outline" disabled={busy || !rows.length} onClick={() => ref.current?.click()}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Upload className="mr-1 h-4 w-4" />}금융거래확인원 PDF 첨부</Button>
    <Dialog open={!!preview} onOpenChange={v => { if (!v && !busy) setPreview(null); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader><DialogTitle>금융거래확인원 반영 확인</DialogTitle></DialogHeader>
        {preview && <div className="overflow-y-auto space-y-3 text-sm">
          <p>일치 {preview.result.matches.length}개 · PDF 미일치 {preview.result.unmatched.length}개 · 하단 배치 {preview.result.bottom.length}개</p>
          {preview.result.matches.map(({ row, entry }) => <div key={row.id} className="border-b pb-2"><p className="font-medium">{entry.order + 1}. {row.project_name}</p><p className="text-muted-foreground">계약보증일 {entry.start} ~ {entry.end} · PDF {entry.page}쪽</p></div>)}
          {!!preview.result.unmatched.length && <section><h3 className="font-medium text-destructive">PDF 미일치 사업</h3>{preview.result.unmatched.map(e => <p key={e.order} className="text-muted-foreground">{e.project}</p>)}</section>}
          {!!preview.result.bottom.length && <section><h3 className="font-medium">맨 아래 배치</h3>{preview.result.bottom.map(r => <p key={r.id} className="text-muted-foreground">{r.project_name}</p>)}</section>}
        </div>}
        <DialogFooter><Button variant="outline" disabled={busy} onClick={() => setPreview(null)}>취소</Button><Button disabled={busy || !preview?.result.matches.length} onClick={save}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}순서·계약보증일 반영</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </>;
}