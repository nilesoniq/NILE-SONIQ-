const FINANCE_ORIGINS = new Set(["https://nilesoniq.com","https://www.nilesoniq.com"]);
const FINANCE_ID = () => crypto.randomUUID();
const FINANCE_NOW = () => new Date().toISOString();

const PESAJET_ZERO_DECIMAL_CURRENCIES = new Set([
  "BIF","CLP","DJF","GNF","ISK","JPY","KMF","KRW","PYG","RWF","UGX","VND","VUV","XAF","XOF","XPF"
]);
const PESAJET_THREE_DECIMAL_CURRENCIES = new Set(["BHD","IQD","JOD","KWD","LYD","OMR","TND"]);

function pesajetAmountMinor(amount, currency) {
  const code = String(currency || "").toUpperCase();
  if (!/^[A-Z]{3}$/.test(code) || !Number.isFinite(Number(amount)) || Number(amount) < 0) return null;
  let digits = 2;
  if (PESAJET_ZERO_DECIMAL_CURRENCIES.has(code)) digits = 0;
  else if (PESAJET_THREE_DECIMAL_CURRENCIES.has(code)) digits = 3;
  const factor = 10 ** digits;
  const scaled = Number(amount) * factor;
  const rounded = Math.round(scaled);
  if (!Number.isSafeInteger(rounded) || Math.abs(scaled - rounded) > 0.000001) return null;
  return rounded;
}

// Called only after the outer Worker has verified the PesaJet HMAC signature.
// It matches a pre-registered receipt by provider reference; no client-supplied
// invoice ID is trusted. Confirmation, receipt event, invoice reconciliation and
// audit record are committed together. It never posts artist royalties.
export async function applyPesaJetPartnerInvoiceWebhook(env, payment) {
  const db = env?.DB;
  const reference = String(payment?.reference || "").trim();
  const eventHash = String(payment?.eventHash || "").trim().toLowerCase();
  if (!db || !reference) return { matched: false };
  let receipt;
  try {
    receipt = await db.prepare(`
      SELECT r.*, i.status AS invoice_status, i.amount_minor AS invoice_amount_minor
      FROM partner_payment_receipts r
      JOIN partner_billing_invoices i ON i.id=r.invoice_id
      WHERE r.payment_provider='pesajet' AND r.provider_reference=?
      LIMIT 1
    `).bind(reference).first();
  } catch (e) {
    // Older environments without the additive AI-finance migration must keep
    // processing ordinary PesaJet payments exactly as before.
    if (/no such table.*partner_(payment_receipts|billing_invoices)/i.test(String(e?.message || e))) {
      return { matched: false };
    }
    throw e;
  }
  if (!receipt) return { matched: false };
  if (!/^[a-f0-9]{64}$/.test(eventHash)) return { matched: true, applied: false, reason: "event_hash_invalid" };

  const prior = await db.prepare("SELECT id FROM partner_payment_receipt_events WHERE provider_event_hash=? LIMIT 1").bind(eventHash).first();
  if (prior) return { matched: true, applied: false, duplicate: true, reason: "event_already_processed" };

  const status = String(payment?.status || "").toUpperCase();
  const success = status === "COMPLETED";
  const failed = ["FAILED","DECLINED","EXPIRED","CANCELLED","CANCELED","REJECTED"].includes(status);
  if (!success && !failed) return { matched: true, applied: false, ignored: true, reason: "unsupported_payment_status" };

  if (receipt.status === "confirmed") {
    const sameTransaction = success && String(receipt.provider_transaction_id || "") === String(payment?.transactionId || "");
    return { matched: true, applied: false, duplicate: sameTransaction, reason: sameTransaction ? "already_confirmed" : "receipt_already_terminal" };
  }
  if (receipt.status !== "pending") return { matched: true, applied: false, reason: "receipt_not_pending" };
  if (["void","disputed","paid"].includes(String(receipt.invoice_status || ""))) {
    return { matched: true, applied: false, reason: "invoice_not_open" };
  }

  const now = FINANCE_NOW();
  const tx = String(payment?.transactionId || "").trim();
  let nextStatus = "failed";
  let evidence = "PesaJet signed failure event";
  if (success) {
    const currency = String(payment?.currency || "").toUpperCase();
    const amountMinor = pesajetAmountMinor(payment?.amount, currency);
    if (!tx) return { matched: true, applied: false, reason: "provider_transaction_id_missing" };
    if (currency !== String(receipt.currency || "").toUpperCase()) return { matched: true, applied: false, reason: "currency_mismatch" };
    if (amountMinor === null || amountMinor !== Number(receipt.amount_minor)) return { matched: true, applied: false, reason: "amount_mismatch" };
    nextStatus = "confirmed";
    evidence = "pesajet:webhook:" + eventHash;
  }

  const eventNote = success
    ? "Signed PesaJet success event matched the registered receipt amount and currency."
    : "Signed PesaJet failure event; no cash was confirmed.";
  const statements = [
    db.prepare(`
      UPDATE partner_payment_receipts
      SET status=?, provider_transaction_id=?, provider_event_hash=?, evidence_reference=?,
          verified_by=?, verified_at=?, updated_at=?
      WHERE id=? AND status='pending' AND NOT EXISTS (
        SELECT 1 FROM partner_payment_receipt_events WHERE provider_event_hash=?
      )
    `).bind(nextStatus, success ? tx : null, eventHash, evidence,
      success ? "pesajet_webhook" : null, success ? now : null, now, receipt.id, eventHash),
    db.prepare(`
      INSERT INTO partner_payment_receipt_events
        (id,receipt_id,previous_status,new_status,provider_event_hash,actor_reference,note)
      SELECT ?,?,'pending',?,?, 'pesajet_webhook',?
      WHERE EXISTS (
        SELECT 1 FROM partner_payment_receipts
        WHERE id=? AND status=? AND provider_event_hash=?
      ) AND NOT EXISTS (
        SELECT 1 FROM partner_payment_receipt_events WHERE provider_event_hash=?
      )
    `).bind(FINANCE_ID(), receipt.id, nextStatus, eventHash, eventNote,
      receipt.id, nextStatus, eventHash, eventHash)
  ];
  if (success) {
    statements.push(db.prepare(`
      UPDATE partner_billing_invoices
      SET status=CASE WHEN (
        SELECT COALESCE(SUM(amount_minor),0) FROM partner_payment_receipts
        WHERE invoice_id=? AND status='confirmed' AND currency=?
      ) >= amount_minor THEN 'paid' ELSE 'partially_paid' END,
      paid_at=CASE WHEN (
        SELECT COALESCE(SUM(amount_minor),0) FROM partner_payment_receipts
        WHERE invoice_id=? AND status='confirmed' AND currency=?
      ) >= amount_minor THEN COALESCE(paid_at,?) ELSE NULL END,
      updated_at=?
      WHERE id=? AND status NOT IN ('void','disputed')
        AND EXISTS (SELECT 1 FROM partner_payment_receipts WHERE id=? AND status='confirmed' AND provider_event_hash=?)
    `).bind(receipt.invoice_id,receipt.currency,receipt.invoice_id,receipt.currency,now,now,receipt.invoice_id,receipt.id,eventHash));
  }
  statements.push(db.prepare(`
    INSERT INTO partner_finance_audit_events
      (id,partner_id,entity_type,entity_id,event_type,actor_reference,details_json)
    SELECT ?,?,'payment_receipt',?, ?, 'pesajet_webhook', ?
    WHERE EXISTS (SELECT 1 FROM partner_payment_receipt_events WHERE provider_event_hash=?)
  `).bind(FINANCE_ID(),receipt.partner_id,receipt.id,
    success ? "pesajet_ai_invoice_cash_confirmed" : "pesajet_ai_invoice_payment_failed",
    JSON.stringify({provider_reference:reference,provider_transaction_id:success?tx:null,currency:receipt.currency,amount_minor:receipt.amount_minor,event_hash:eventHash}),
    eventHash));

  try {
    await db.batch(statements);
  } catch (e) {
    console.error("AI partner PesaJet receipt update failed", e?.message || e);
    return { matched: true, applied: false, reason: "receipt_update_conflict" };
  }

  const updated = await db.prepare("SELECT status,provider_transaction_id,provider_event_hash FROM partner_payment_receipts WHERE id=?").bind(receipt.id).first();
  if (updated?.provider_event_hash !== eventHash || updated?.status !== nextStatus) {
    const duplicate = await db.prepare("SELECT id FROM partner_payment_receipt_events WHERE provider_event_hash=?").bind(eventHash).first();
    return { matched: true, applied: false, duplicate: Boolean(duplicate), reason: duplicate ? "event_already_processed" : "receipt_update_conflict" };
  }
  let invoiceStatus = receipt.invoice_status;
  if (success) {
    const invoice = await db.prepare("SELECT status FROM partner_billing_invoices WHERE id=?").bind(receipt.invoice_id).first();
    invoiceStatus = invoice?.status || invoiceStatus;
  }
  return { matched: true, applied: true, status: nextStatus, invoice_status: invoiceStatus, cash_confirmed: success };
}

export async function partnerFinanceRoute(request, env, path, deps) {
  const { db, currentUser, getAdmin, isFounderUser, isFounderAdmin, error, json, readBody, enforceBodyLimit } = deps;
  const method = request.method;
  const origin = request.headers.get("Origin");
  const requireOrigin = () => FINANCE_ORIGINS.has(origin);
  const userForRequest = async () => {
    if (!requireOrigin()) return { response: error("Finance requests must originate from NileSoniq",403) };
    const user = await currentUser(request,env);
    if (!user) return { response: error("Authentication required",401) };
    return { user };
  };
  const founderForRequest = async () => {
    const auth = await userForRequest();
    if (auth.response) return auth;
    const admin = await getAdmin(env,auth.user);
    if (!admin || !(isFounderUser(auth.user) && isFounderAdmin(admin))) {
      return { response: error("Founder access required",403) };
    }
    return { user:auth.user, admin };
  };
  const parseBody = async () => {
    const body = await readBody();
    if (enforceBodyLimit()) return { response:enforceBodyLimit() };
    if (!body) return { response:error("A valid JSON request body is required",400) };
    return { body };
  };
  const audit = (entityType,entityId,eventType,actor,details={},partnerId=null) =>
    db.prepare("INSERT INTO partner_finance_audit_events(id,partner_id,entity_type,entity_id,event_type,actor_reference,details_json) VALUES(?,?,?,?,?,?,?)")
      .bind(FINANCE_ID(),partnerId,entityType,String(entityId),eventType,String(actor).slice(0,160),JSON.stringify(details).slice(0,4000));
  const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value||"")) && Number.isFinite(Date.parse(String(value)+"T00:00:00Z"));
  const minor = value => Number.isSafeInteger(Number(value)) && Number(value)>0 ? Number(value) : null;

  if (path === "/api/partner/finance/artist") {
    if (method !== "GET") return error("Method not allowed",405);
    const auth=await userForRequest(); if(auth.response)return auth.response;
    const artist=await env.DB.prepare("SELECT id FROM artists WHERE user_id=? LIMIT 1").bind(auth.user.id).first();
    if(!artist)return error("Artist account required",403);
    try {
      const [balances,ledger,methods]=await Promise.all([
        db.prepare("SELECT currency,available_amount_minor,lifetime_earned_minor,lifetime_paid_minor,updated_at FROM partner_ai_artist_balances WHERE artist_id=? ORDER BY currency").bind(artist.id).all(),
        db.prepare("SELECT id,currency,entry_type,source_reference,amount_minor,direction,balance_after_minor,status,created_at FROM partner_ai_artist_ledger WHERE artist_id=? ORDER BY datetime(created_at) DESC LIMIT 100").bind(artist.id).all(),
        db.prepare("SELECT id,payout_provider,method_type,country_code,currency,masked_destination,status,verified_at,created_at FROM partner_ai_payout_methods WHERE artist_id=? ORDER BY datetime(created_at) DESC").bind(artist.id).all()
      ]);
      return json({success:true,artist_id:artist.id,balances:balances.results||[],transactions:ledger.results||[],payout_methods:methods.results||[]},200,{"Cache-Control":"private, no-store"});
    } catch(e) { console.error("AI artist finance read failed",e?.message||e); return error("AI earnings are not available until the finance migration is installed on this environment",503); }
  }

  if (path === "/api/partner/finance/admin") {
    if(method!=="GET")return error("Method not allowed",405);
    const auth=await founderForRequest();if(auth.response)return auth.response;
    try {
      const [invoices,receipts,payouts,balances,totals]=await Promise.all([
        db.prepare("SELECT i.id,i.partner_id,p.display_name AS partner_name,i.invoice_number,i.currency,i.amount_minor,i.status,i.period_start,i.period_end,i.issued_at,i.due_at,i.paid_at FROM partner_billing_invoices i JOIN partner_accounts p ON p.id=i.partner_id ORDER BY datetime(i.created_at) DESC LIMIT 100").all(),
        db.prepare("SELECT r.id,r.partner_id,p.display_name AS partner_name,r.invoice_id,r.payment_provider,r.provider_reference,r.provider_transaction_id,r.currency,r.amount_minor,r.status,r.verified_at,r.created_at FROM partner_payment_receipts r JOIN partner_accounts p ON p.id=r.partner_id ORDER BY datetime(r.created_at) DESC LIMIT 100").all(),
        db.prepare("SELECT id,artist_id,payout_method_id,amount_minor,currency,status,provider_reference,provider_transaction_id,reviewed_at,paid_at,failure_reason,created_at FROM partner_ai_payout_requests ORDER BY datetime(created_at) DESC LIMIT 100").all(),
        db.prepare("SELECT currency,COUNT(*) AS artists,SUM(available_amount_minor) AS available_minor,SUM(lifetime_earned_minor) AS lifetime_earned_minor FROM partner_ai_artist_balances GROUP BY currency").all(),
        db.prepare("SELECT (SELECT COUNT(*) FROM partner_accounts) AS partners,(SELECT COUNT(*) FROM partner_billing_invoices) AS invoices,(SELECT COUNT(*) FROM partner_payment_receipts WHERE status='confirmed') AS confirmed_receipts,(SELECT COUNT(*) FROM partner_ai_payout_requests WHERE status IN ('pending_approval','approved','processing')) AS pending_payouts").first()
      ]);
      return json({success:true,summary:totals||{},balances:balances.results||[],invoices:invoices.results||[],receipts:receipts.results||[],payout_requests:payouts.results||[]},200,{"Cache-Control":"private, no-store"});
    } catch(e) { console.error("Founder AI finance read failed",e?.message||e); return error("AI partner finance is not available until the finance migration is installed on this environment",503); }
  }

  if(path==="/api/partner/finance/invoices" && method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const parsed=await parseBody();if(parsed.response)return parsed.response;const b=parsed.body;
    const partnerId=String(b.partner_id||"").trim(),runId=String(b.calculation_run_id||"").trim();
    const invoiceNumber=String(b.invoice_number||"").trim().slice(0,80);
    const dueAt=b.due_at?String(b.due_at):null;
    if(!partnerId||!runId||!invoiceNumber||!validDate(b.period_start)||!validDate(b.period_end)||b.period_end<=b.period_start)return error("partner_id, calculation_run_id, invoice_number and a valid billing period are required",400);
    const run=await db.prepare("SELECT id,partner_id,schedule_id,period_start,period_end,run_type,status,currency,gross_amount_minor FROM partner_royalty_calculation_runs WHERE id=?").bind(runId).first();
    if(!run||run.partner_id!==partnerId||run.run_type!=="production"||!["approved","posted"].includes(run.status))return error("Invoice requires an approved production royalty calculation for this partner",409);
    if(run.period_start!==b.period_start||run.period_end!==b.period_end||!Number.isSafeInteger(Number(run.gross_amount_minor))||Number(run.gross_amount_minor)<=0)return error("Invoice period or calculation amount does not match the approved run",409);
    const partner=await db.prepare("SELECT id,status FROM partner_accounts WHERE id=?").bind(partnerId).first();
    if(!partner||!["approved","active"].includes(String(partner.status||"").toLowerCase()))return error("Partner account must be approved before invoicing",409);
    const held=await db.prepare("SELECT COUNT(*) AS n FROM partner_royalty_allocations WHERE calculation_run_id=? AND allocation_status NOT IN ('approved','payable','settled')").bind(runId).first();
    if(Number(held?.n||0)>0)return error("The production calculation contains allocations that are not approved for payment",409);
    const id=FINANCE_ID(),now=FINANCE_NOW();
    try {
      await db.batch([
        db.prepare("INSERT INTO partner_billing_invoices(id,partner_id,schedule_id,calculation_run_id,invoice_number,period_start,period_end,currency,amount_minor,status,issued_at,due_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,'issued',?,?,?)")
          .bind(id,partnerId,run.schedule_id,runId,invoiceNumber,b.period_start,b.period_end,run.currency,Number(run.gross_amount_minor),now,dueAt,auth.admin.id),
        audit("invoice",id,"invoice_issued",auth.user.id,{invoice_number:invoiceNumber,amount_minor:Number(run.gross_amount_minor),currency:run.currency,calculation_run_id:runId},partnerId)
      ]);
      return json({success:true,invoice_id:id,status:"issued",amount_minor:Number(run.gross_amount_minor),currency:run.currency},201,{"Cache-Control":"no-store"});
    } catch(e){console.error("AI partner invoice creation failed",e?.message||e);return error("Invoice could not be created; check invoice number and finance migration",409);}
  }

  if(path==="/api/partner/finance/receipts" && method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const parsed=await parseBody();if(parsed.response)return parsed.response;const b=parsed.body;
    const invoiceId=String(b.invoice_id||"").trim(),provider=String(b.payment_provider||"").trim();
    const amount=minor(b.amount_minor),providerRef=String(b.provider_reference||"").trim(),idem=String(b.idempotency_key||request.headers.get("Idempotency-Key")||"").trim();
    if(!invoiceId||!amount||!providerRef||!idem)return error("invoice_id, amount_minor, provider_reference and idempotency_key are required",400);
    if(!["pesajet","bank_transfer","manual_reconciliation","card_gateway"].includes(provider))return error("Unsupported payment provider",400);
    if(provider==="card_gateway")return error("International card collection is not enabled until NileSoniq approves and connects a card provider",409);
    const invoice=await db.prepare("SELECT id,partner_id,currency,status FROM partner_billing_invoices WHERE id=?").bind(invoiceId).first();
    if(!invoice||["void","disputed","paid"].includes(invoice.status))return error("Invoice is not open for payment",409);
    const id=FINANCE_ID();
    try {
      await db.batch([
        db.prepare("INSERT INTO partner_payment_receipts(id,partner_id,invoice_id,payment_provider,provider_reference,idempotency_key,currency,amount_minor,status,evidence_reference) VALUES(?,?,?,?,?,?,?,?, 'pending',?)")
          .bind(id,invoice.partner_id,invoiceId,provider,providerRef,idem,invoice.currency,amount,b.evidence_reference?String(b.evidence_reference).slice(0,500):null),
        audit("receipt",id,"payment_receipt_registered",auth.user.id,{payment_provider:provider,amount_minor:amount,currency:invoice.currency},invoice.partner_id)
      ]);
      return json({success:true,receipt_id:id,status:"pending",cash_confirmed:false},201,{"Cache-Control":"no-store"});
    } catch(e){console.error("AI payment receipt registration failed",e?.message||e);return error("Receipt already exists or could not be registered",409);}
  }

  const confirmReceipt=path.match(/^\/api\/partner\/finance\/receipts\/([^/]+)\/confirm$/);
  if(confirmReceipt && method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const parsed=await parseBody();if(parsed.response)return parsed.response;const b=parsed.body;
    const tx=String(b.provider_transaction_id||"").trim(),evidence=String(b.evidence_reference||"").trim(),note=String(b.note||"").slice(0,500);
    if(!tx||!evidence)return error("A provider transaction ID and evidence reference are required to confirm cash",400);
    const receipt=await db.prepare("SELECT * FROM partner_payment_receipts WHERE id=?").bind(confirmReceipt[1]).first();
    if(!receipt)return error("Receipt not found",404);
    if(receipt.status==="confirmed")return json({success:true,duplicate:true,status:"confirmed",receipt_id:receipt.id},200,{"Cache-Control":"no-store"});
    if(receipt.status!=="pending")return error("Only pending receipts can be confirmed",409);
    const now=FINANCE_NOW();
    try {
      await db.batch([
        db.prepare("UPDATE partner_payment_receipts SET status='confirmed',provider_transaction_id=?,evidence_reference=?,verified_by=?,verified_at=?,updated_at=? WHERE id=? AND status='pending'")
          .bind(tx,evidence,auth.user.id,now,now,receipt.id),
        db.prepare("INSERT INTO partner_payment_receipt_events(id,receipt_id,previous_status,new_status,provider_event_hash,actor_reference,note) VALUES(?,?,'pending','confirmed',NULL,?,?)")
          .bind(FINANCE_ID(),receipt.id,auth.user.id,note||"Founder verified against provider or bank records"),
        audit("receipt",receipt.id,"cash_receipt_confirmed",auth.user.id,{provider:receipt.payment_provider,provider_transaction_id:tx,evidence_reference:evidence},receipt.partner_id)
      ]);
      const updated=await db.prepare("SELECT status FROM partner_payment_receipts WHERE id=?").bind(receipt.id).first();
      if(updated?.status!=="confirmed")return error("Receipt confirmation was not applied",409);
      return json({success:true,receipt_id:receipt.id,status:"confirmed",cash_confirmed:true},200,{"Cache-Control":"no-store"});
    }catch(e){console.error("AI receipt confirmation failed",e?.message||e);return error("Receipt could not be confirmed",409);}
  }

  const reconcile=path.match(/^\/api\/partner\/finance\/invoices\/([^/]+)\/reconcile$/);
  if(reconcile && method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const invoice=await db.prepare("SELECT * FROM partner_billing_invoices WHERE id=?").bind(reconcile[1]).first();
    if(!invoice)return error("Invoice not found",404);
    if(["void","disputed"].includes(invoice.status))return error("Voided or disputed invoices cannot be reconciled as paid",409);
    const receipts=await db.prepare("SELECT COALESCE(SUM(amount_minor),0) AS confirmed_minor FROM partner_payment_receipts WHERE invoice_id=? AND status='confirmed'").bind(invoice.id).first();
    const confirmed=Number(receipts?.confirmed_minor||0),now=FINANCE_NOW();
    const next=confirmed>=Number(invoice.amount_minor)?"paid":confirmed>0?"partially_paid":"issued";
    try {
      await db.batch([
        db.prepare("UPDATE partner_billing_invoices SET status=?,paid_at=?,updated_at=? WHERE id=? AND status NOT IN ('void','disputed')")
          .bind(next,next==="paid"?now:null,now,invoice.id),
        audit("invoice",invoice.id,"invoice_payment_reconciled",auth.user.id,{confirmed_receipts_minor:confirmed,invoice_amount_minor:invoice.amount_minor,new_status:next},invoice.partner_id)
      ]);
      return json({success:true,invoice_id:invoice.id,status:next,confirmed_receipts_minor:confirmed,invoice_amount_minor:invoice.amount_minor,cash_confirmed:next==="paid"},200,{"Cache-Control":"no-store"});
    }catch(e){console.error("AI invoice reconciliation failed",e?.message||e);return error("Invoice reconciliation failed",409);}
  }

  const postRoyalties=path.match(/^\/api\/partner\/finance\/invoices\/([^/]+)\/post-royalties$/);
  if(postRoyalties && method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const invoice=await db.prepare("SELECT * FROM partner_billing_invoices WHERE id=?").bind(postRoyalties[1]).first();
    if(!invoice)return error("Invoice not found",404);
    if(invoice.status!=="paid"||!invoice.calculation_run_id)return error("Artist earnings can only be posted after the linked invoice is fully paid",409);
    const run=await db.prepare("SELECT status,run_type FROM partner_royalty_calculation_runs WHERE id=? AND partner_id=?").bind(invoice.calculation_run_id,invoice.partner_id).first();
    if(!run||run.run_type!=="production"||!["approved","posted"].includes(run.status))return error("An approved production calculation is required",409);
    const allocations=await db.prepare("SELECT id,payee_reference,net_allocation_minor,currency,allocation_status FROM partner_royalty_allocations WHERE calculation_run_id=? ORDER BY id").bind(invoice.calculation_run_id).all();
    const rows=(allocations.results||[]).filter(a=>Number(a.net_allocation_minor)>0);
    if(!rows.length)return error("No payable artist allocations were found",409);
    const receipts=await db.prepare("SELECT id,amount_minor,currency FROM partner_payment_receipts WHERE invoice_id=? AND status='confirmed' ORDER BY datetime(verified_at),id").bind(invoice.id).all();
    const cash=(receipts.results||[]).map(r=>({...r,remaining:Number(r.amount_minor)}));
    if(cash.reduce((n,r)=>n+r.remaining,0)<Number(invoice.amount_minor))return error("Confirmed receipts do not cover the full invoice",409);
    const statements=[],balanceCache=new Map();let posted=0,held=0;
    for(const a of rows) {
      if(!["approved","payable","settled"].includes(a.allocation_status))return error("Every allocation must be approved before any artist earnings are posted",409);
      const artistId=String(a.payee_reference||"");
      if(!artistId || !await db.prepare("SELECT id FROM artists WHERE id=?").bind(artistId).first()) {
        held++;return error("A rightsholder allocation has no verified NileSoniq artist account mapping. No earnings were posted; map external rightsholders separately.",409);
      }
      const existing=await db.prepare("SELECT id FROM partner_ai_royalty_postings WHERE invoice_id=? AND allocation_id=?").bind(invoice.id,a.id).first();
      if(existing)continue;
      let remaining=Number(a.net_allocation_minor),currency=String(a.currency||invoice.currency);
      if(currency!==invoice.currency)return error("Allocation currency does not match invoice currency",409);
      for(const receipt of cash) {
        if(remaining<=0)break;
        if(receipt.currency!==currency)continue;
        const used=Math.min(remaining,receipt.remaining);
        if(!used)continue;
        const postingId=FINANCE_ID(),ledgerId=FINANCE_ID();
        const cacheKey=artistId+":"+currency;
        if(!balanceCache.has(cacheKey)) {
          const bal=await db.prepare("SELECT available_amount_minor,lifetime_earned_minor FROM partner_ai_artist_balances WHERE artist_id=? AND currency=?").bind(artistId,currency).first();
          balanceCache.set(cacheKey,{available:Number(bal?.available_amount_minor||0),earned:Number(bal?.lifetime_earned_minor||0)});
        }
        const bal=balanceCache.get(cacheKey);bal.available+=used;bal.earned+=used;
        statements.push(
          db.prepare("INSERT INTO partner_ai_royalty_postings(id,partner_id,invoice_id,payment_receipt_id,calculation_run_id,allocation_id,artist_id,amount_minor,currency) VALUES(?,?,?,?,?,?,?,?,?)")
            .bind(postingId,invoice.partner_id,invoice.id,receipt.id,invoice.calculation_run_id,a.id,artistId,used,currency),
          db.prepare("INSERT INTO partner_ai_artist_balances(artist_id,currency,available_amount_minor,lifetime_earned_minor,lifetime_paid_minor) VALUES(?,?,?, ?,0) ON CONFLICT(artist_id,currency) DO UPDATE SET available_amount_minor=available_amount_minor+excluded.available_amount_minor,lifetime_earned_minor=lifetime_earned_minor+excluded.lifetime_earned_minor,updated_at=datetime('now')")
            .bind(artistId,currency,used,used),
          db.prepare("INSERT INTO partner_ai_artist_ledger(id,artist_id,currency,entry_type,source_reference,posting_id,amount_minor,direction,balance_after_minor) VALUES(?,?,?,'royalty_credit',?,?,?,'credit',?)")
            .bind(ledgerId,artistId,currency,postingId,postingId,used,bal.available)
        );
        receipt.remaining-=used;remaining-=used;posted++;
      }
      if(remaining>0)return error("Confirmed cash could not cover all royalty allocations; no postings were saved",409);
    }
    if(!statements.length)return json({success:true,duplicate:true,posted_allocations:0,message:"All eligible allocations were already posted"},200,{"Cache-Control":"no-store"});
    statements.push(audit("invoice",invoice.id,"artist_ai_royalties_posted",auth.user.id,{posting_rows:posted,allocation_count:rows.length},invoice.partner_id));
    try {
      await db.batch(statements);
      return json({success:true,posted_allocations:posted,artist_balances_updated:true,cash_confirmed:true,invoice_id:invoice.id},200,{"Cache-Control":"no-store"});
    }catch(e){console.error("AI royalty posting batch failed",e?.message||e);return error("Royalty posting was not completed. No partial batch was accepted.",409);}
  }

  if(path==="/api/partner/finance/artist/payout-methods" && method==="POST") {
    const auth=await userForRequest();if(auth.response)return auth.response;
    const artist=await env.DB.prepare("SELECT id FROM artists WHERE user_id=? LIMIT 1").bind(auth.user.id).first();
    if(!artist)return error("Artist account required",403);
    const parsed=await parseBody();if(parsed.response)return parsed.response;const b=parsed.body;
    const provider=String(b.payout_provider||""),type=String(b.method_type||""),country=String(b.country_code||"").toUpperCase(),currency=String(b.currency||"").toUpperCase();
    const recipient=String(b.provider_recipient_reference||"").trim(),masked=String(b.masked_destination||"").trim();
    if(!["pesajet","bank_transfer"].includes(provider)||!["ug_mobile_money","bank_account","international_transfer"].includes(type)||!/^[A-Z]{2}$/.test(country)||!/^[A-Z]{3}$/.test(currency)||!recipient||recipient.length>200||!masked||masked.length>100)return error("Provide a supported payout route, country, currency and provider-issued recipient reference with a masked destination",400);
    if(provider==="pesajet"&&(country!=="UG"||currency!=="UGX"||type!=="ug_mobile_money"))return error("PesaJet payout methods are currently limited to Uganda mobile money in UGX",400);
    const id=FINANCE_ID();
    try {
      await db.prepare("INSERT INTO partner_ai_payout_methods(id,artist_id,payout_provider,method_type,country_code,currency,provider_recipient_reference,masked_destination,status) VALUES(?,?,?,?,?,?,?,?, 'pending_verification')")
        .bind(id,artist.id,provider,type,country,currency,recipient,masked).run();
      return json({success:true,payout_method_id:id,status:"pending_verification",payouts_enabled:false},201,{"Cache-Control":"no-store"});
    }catch(e){return error("Payout method could not be saved or already exists",409);}
  }

  if(path==="/api/partner/finance/artist/payout-requests" && method==="POST") {
    const auth=await userForRequest();if(auth.response)return auth.response;
    const artist=await env.DB.prepare("SELECT id FROM artists WHERE user_id=? LIMIT 1").bind(auth.user.id).first();
    if(!artist)return error("Artist account required",403);
    const parsed=await parseBody();if(parsed.response)return parsed.response;const b=parsed.body;
    const amount=minor(b.amount_minor),methodId=String(b.payout_method_id||""),idem=String(b.idempotency_key||request.headers.get("Idempotency-Key")||"");
    if(!amount||!methodId||!idem)return error("amount_minor, payout_method_id and idempotency_key are required",400);
    const payoutMethod=await db.prepare("SELECT id,currency,status FROM partner_ai_payout_methods WHERE id=? AND artist_id=?").bind(methodId,artist.id).first();
    if(!payoutMethod||payoutMethod.status!=="active")return error("Choose a verified active AI payout method",409);
    const balance=await db.prepare("SELECT available_amount_minor FROM partner_ai_artist_balances WHERE artist_id=? AND currency=?").bind(artist.id,payoutMethod.currency).first();
    if(Number(balance?.available_amount_minor||0)<amount)return error("AI earnings balance is insufficient",409);
    const id=FINANCE_ID();
    try {
      await db.prepare("INSERT INTO partner_ai_payout_requests(id,artist_id,payout_method_id,amount_minor,currency,idempotency_key,status) VALUES(?,?,?,?,?,?,'pending_approval')")
        .bind(id,artist.id,methodId,amount,payoutMethod.currency,idem).run();
      return json({success:true,payout_request_id:id,status:"pending_approval",balance_debited:false},201,{"Cache-Control":"no-store"});
    }catch(e){return error("Payout request already exists or could not be saved",409);}
  }

  const reviewPayout=path.match(/^\/api\/partner\/finance\/payout-requests\/([^/]+)\/review$/);
  if(reviewPayout&&method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const parsed=await parseBody();if(parsed.response)return parsed.response;const status=String(parsed.body.status||"");
    if(!["approved","cancelled"].includes(status))return error("Payout review status must be approved or cancelled",400);
    const row=await db.prepare("SELECT id,status FROM partner_ai_payout_requests WHERE id=?").bind(reviewPayout[1]).first();
    if(!row)return error("Payout request not found",404);
    if(row.status!=="pending_approval")return error("Only pending payout requests can be reviewed",409);
    const now=FINANCE_NOW();
    await db.batch([
      db.prepare("UPDATE partner_ai_payout_requests SET status=?,reviewed_by=?,reviewed_at=?,updated_at=? WHERE id=? AND status='pending_approval'").bind(status,auth.user.id,now,now,row.id),
      audit("payout_request",row.id,"payout_request_reviewed",auth.user.id,{status})
    ]);
    return json({success:true,payout_request_id:row.id,status,balance_debited:false},200,{"Cache-Control":"no-store"});
  }

  const confirmPayout=path.match(/^\/api\/partner\/finance\/payout-requests\/([^/]+)\/confirm$/);
  if(confirmPayout&&method==="POST") {
    const auth=await founderForRequest();if(auth.response)return auth.response;
    const parsed=await parseBody();if(parsed.response)return parsed.response;const b=parsed.body;
    const tx=String(b.provider_transaction_id||"").trim(),evidence=String(b.evidence_reference||"").trim();
    if(!tx||!evidence)return error("Provider transaction ID and payout evidence reference are required",400);
    const payout=await db.prepare("SELECT p.*,m.status AS method_status FROM partner_ai_payout_requests p JOIN partner_ai_payout_methods m ON m.id=p.payout_method_id WHERE p.id=?").bind(confirmPayout[1]).first();
    if(!payout)return error("Payout request not found",404);
    if(payout.status==="paid")return json({success:true,duplicate:true,status:"paid"},200,{"Cache-Control":"no-store"});
    if(payout.status!=="approved"||payout.method_status!=="active")return error("Only approved requests with an active verified payout method can be confirmed",409);
    const bal=await db.prepare("SELECT available_amount_minor,lifetime_paid_minor FROM partner_ai_artist_balances WHERE artist_id=? AND currency=?").bind(payout.artist_id,payout.currency).first();
    if(Number(bal?.available_amount_minor||0)<Number(payout.amount_minor))return error("Available AI earnings are insufficient to settle this payout",409);
    const after=Number(bal.available_amount_minor)-Number(payout.amount_minor),now=FINANCE_NOW();
    try {
      await db.batch([
        db.prepare("UPDATE partner_ai_artist_balances SET available_amount_minor=available_amount_minor-?,lifetime_paid_minor=lifetime_paid_minor+?,updated_at=? WHERE artist_id=? AND currency=? AND available_amount_minor>=?")
          .bind(payout.amount_minor,payout.amount_minor,now,payout.artist_id,payout.currency,payout.amount_minor),
        db.prepare("INSERT INTO partner_ai_artist_ledger(id,artist_id,currency,entry_type,source_reference,payout_request_id,amount_minor,direction,balance_after_minor) SELECT ?,?,?, 'payout_debit',?,?,?,'debit',? WHERE changes()=1")
          .bind(FINANCE_ID(),payout.artist_id,payout.currency,"payout:"+payout.id,payout.id,payout.amount_minor,after),
        db.prepare("UPDATE partner_ai_payout_requests SET status='paid',provider_transaction_id=?,provider_reference=?,paid_at=?,updated_at=? WHERE id=? AND status='approved' AND EXISTS(SELECT 1 FROM partner_ai_artist_ledger WHERE entry_type='payout_debit' AND source_reference=?)")
          .bind(tx,evidence,now,now,payout.id,"payout:"+payout.id),
        audit("payout_request",payout.id,"artist_ai_payout_confirmed",auth.user.id,{provider_transaction_id:tx,evidence_reference:evidence,amount_minor:payout.amount_minor,currency:payout.currency})
      ]);
      const final=await db.prepare("SELECT status FROM partner_ai_payout_requests WHERE id=?").bind(payout.id).first();
      if(final?.status!=="paid")return error("Payout confirmation was not applied",409);
      return json({success:true,payout_request_id:payout.id,status:"paid",balance_debited:true},200,{"Cache-Control":"no-store"});
    }catch(e){console.error("AI payout confirmation failed",e?.message||e);return error("Payout could not be confirmed",409);}
  }

  if(path.startsWith("/api/partner/finance/"))return error("Finance route not found",404);
  return null;
}
