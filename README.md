# Sioniq Playwright Automation

UI automation suite for the Sioniq QA environment. Playwright + JavaScript, Page Object Model.

Built to the conventions in `Playwright-Automation-Basics.pdf`.

---

## Status

| Layer | State |
|---|---|
| Config, fixtures, utils, reporters | Verified working |
| Login page object + login suite | **5 tests passing** against qa.sioniq.com |
| Metal Inward page object + TC-MI-001 add-record E2E | **Passing headed** — submits a real record, asserts voucher no, opens report preview |
| Brand Inward page object + TC-BRIN-001 add-record E2E | **Passing headed** — same journey on the Brand tab (MRP pricing, manual hierarchy) |
| Stone Inward page object + TC-E2E-001 add-record E2E | **Passing headed** — Stone tab without tare (UOM conversion, auto rate, discount/return %) |
| Alloy Inward page object + TC-AI-001 add-record E2E | **Passing headed** — single-screen form at /prc/view-alloy-inward; pricing asserted via self-consistency poll (tax engine lands values one at a time) |
| Bullion Inward page object + TC-BUI-001 add-record E2E | **Blocked by app bug (29-08-2026)** — flow updated for the new mandatory Additional Charges (item-level + bill-level before Add Items); Submit now silently does nothing after Add Items. Spec turns green when dev fixes Submit |
| Master add operations (tests/masters/master-add-operations) | **Passing headed** — TC-EMP-001 Employee → TC-USR-001 User → TC-SMH-001 Smith → TC-CNT-001 Locker Counter → TC-ELC-001 Locker Assignment, one Sioniquser&lt;N&gt; iteration per run |
| Production E2E workflow (tests/e2e/production-concept-workflow, TC-PRD-E2E-01…08) | **All 8 steps passing headed** (concept master data moved on 21-09-2026: Concept For "Imit", setting type "Met Stone Setting 5" — both specs updated) — Concept (create/upload/approve) → Job Work → Assignment → Movement Accept → Worker Issue/Receipt (CAD) → Transfer+Accept (Casting) → Issue/Receipt with item → Job Finalize + barcode. Integration chain: document numbers flow via e2e-production-state.json; every step resumes/skips what's already done |
| Production - Concept - CAD - Material workflow (tests/e2e/production-cad-material-workflow, TC-CADM-01…15) | **All 15 steps passing headed (22-09-2026, order per the QA lead's recording)** — the concept chain split into its 3 concept steps (create / upload / approval) → Job Work → Job Assignment (captures the J-series production no) → Process Movement Accept (CAD) → Worker Issue (CAD, Prabhat) → **CAD Upload** while the job is with the CAD worker (Production > Planning > CAD, Upload tab: Worker + Production No J###.1 + 3D Volume + Approx Weight + image) → **CAD Approval** (Approval tab: image card checkbox + Status "Approve") → Worker Receipt (CAD) → Transfer to Casting + Accept → Worker Issue (Casting, **the newest Sioniquser<N>** - read from sioniquser-counter.json as the masters suite's last completed iteration, CASTING_WORKER=<name> overrides; `npm run test:cadm` runs tests/masters and then this chain so every run exercises the employee created minutes earlier) → **Material Issue** (Production > Operations > Material Transaction, Issue tab: employee **Asmi** whose locker "Conter Ab" holds Gold,Ring-Tendulkar 91.60 stock; Metal / **Stock**; tick the stock row - preferred Met Stone Setting 5 / Gold,Ring-Tendulkar / 91.60, falling back to the same article under any metal type, then the same metal type, then any 91.60 Gold row, largest balance first, because the locker rows drift between runs (22-09-2026: the preferred row was used up) → Add opens the **"Metal — Configure" dialog**: Assign Type **Production** + Production No + Gross Weight 50 g, capped to the stock row's remaining balance → Add; the issued row's metal type + article are kept in the state file) → **Material Receipt** 5 g (Receipt tab: same header + Stock Identity Type; the pending grid aggregates the worker's open issues per purity + metal type, so the row is keyed by 91.6 + the issued metal type → Add opens the **"Metal Detail Entry" dialog**: receipt purity 91.60, metal type + article of the ISSUED row so the metal returns to the same stock row, other mandatory selects take their first option, received weight → **Add to Grid**) → Worker Receipt with item 40.000 g (Move to Job Finalize). Material moves exist ONLY at Casting (QA lead). Own state file e2e-cad-material-state.json; steps 06+ refuse to run on an empty state (the grid helpers would otherwise act on somebody else's job). Test cases: test-cases/QA_Production_Concept_CAD_Material_Test_Cases_Industry_Standard.xlsx (TC-E2E-CADM-001, 150 steps) |
| Master Design E2E workflow (tests/e2e/production-master-design-workflow, TC-PRD-MD-01…08) | **All 8 steps passing headed** — same chain seeded from Master Design (design RDDDD# series); own state file. Known app bug encoded: filtering the Design Number dropdown on Job Work breaks Submit silently — the spec selects the design card from the full grid instead |
| Order - Inhouse - Production workflow (tests/e2e/order-inhouse-production-workflow, TC-PRD-OB-01…08) | **All 8 steps passing headed (re-verified 21-09-2026)** — the grids key rows by the PRODUCTION no (J-series) since 19-09; `rowKey()` now returns both P and J keys (the earlier "not in the Job Finalize queue" was a wrong-key lookup, the job was there as J413.1). Casting worker Sioniquser16 (Sioniquser11 is no longer offered for Casting) — Order Booking → inhouse Job Work (Procurement > Issue: Order/Inhouse/Cochin, PP## series) → same downstream to the barcode; own state file |
| Order - Outsource - Lot - Barcode workflow (tests/e2e/order-outsource-lot-barcode-workflow, TC-OLG-01…05) | **All 5 steps passing headed** — Stock Order → outsource Job Work (Issue: Order/Outsource/vendor RAJA, PP##) → Metal Inward jobwork return (Sub Txn "Jobwork" + Inward Type "Order"; one `jobWorkItemNo` pick fills the item, M##) → Lot Generation (/inv/view-lot-generation, employee Ubaid + BU Cochin, NNN##) → Barcode (/inv/view-barcode-generation **as user suja**; three mandatory description dropdowns; tag verified in Generated Tags); own state file e2e-order-lot-state.json |
| B2B Order - Inhouse - Production workflow (tests/e2e/b2b-order-inhouse-production-workflow, TC-B2B-PRD-01…08) | **All 8 steps passing headed** — B2B Order Booking (customer Luxurio, Making Type "Job Work", BB## series) → inhouse Job Work (the Issue grid lists B2B orders under Generation Type "Order" too, PP##) → same downstream to the barcode; own state file e2e-b2border-state.json |
| B2B Order - Outsource - Lot - Barcode workflow (tests/e2e/b2b-order-outsource-lot-barcode-workflow, TC-B2B-OLG-01…05) | **All 5 steps passing headed** — B2B Order Booking (Making Type "Job Work", BB##, + Add Files image) → outsource Job Work (vendor RAJA, PP##) → Metal Inward jobwork return (M##) → Lot Generation (NNN##) → Barcode **as user suja** (tag verified in Generated Tags); print-preview checks at every Print dialog; own state file e2e-b2b-order-lot-state.json |
| B2B Sample - Outsource - Delivery workflow (tests/e2e/b2b-sample-outsource-delivery-workflow, TC-B2B-SD-01…04) | **All 4 steps passing headed (re-verified 19-09-2026; the order page tab is now named "B2B")** — B2B order + Add Sample panel (manual Rate, Yes-confirm) registers the sample under its OWN sample no → Sample Issue outsource (Issue page Sample tab, vendor RAJA) → Sample Receipt (/prc/app-repair-setup Sample tab, Submit Receipt) → Sample Delivery (/sls/app-sample-setup, dispatch Our Employee); grids key by the sample no, captured post-save; own state file e2e-b2b-sample-delivery-state.json |
| B2B Sample Registration - Outsource workflow (tests/e2e/b2b-sample-registration-outsource-workflow, TC-B2B-SR-01…05) | **All 5 steps passing headed** — plain B2B order (no sample) → Sample Registration page registers a sample AGAINST the order no (RC No. typeahead + record-wise Add Sample panel, then wizard Next → Submit; CreateSample returns the sample no) → outsource issue → receipt → delivery; own state file e2e-b2b-samplereg-state.json |
| B2B Sample Registration - Inhouse Production workflow (tests/e2e/b2b-sample-registration-inhouse-production-workflow, TC-B2B-SRI-01…09) | **All 9 steps passing headed** — B2B order → Sample Registration → inhouse Sample Issue (production unit Cochin) → Job Assignment (source "Sample" + Item Type/BU structural picks, save verified) → Process Movement → Worker Issue/Receipt ×2 (final Casting receipt checks **Finalize Sample**) → Sample Receipt (Repair page, Inhouse) → Sample Delivery. Samples have NO Job Finalize/barcode step. Own state file e2e-b2b-samplereg-inhouse-state.json |
| B2B Sample - Inhouse Production workflow (tests/e2e/b2b-sample-inhouse-workflow, TC-B2B-SMP-01…08) | **All 8 steps passing headed** — B2B order WITH sample (Add Sample panel + 2 images) → inhouse Sample Issue → Job Assignment (source "Sample"; samples from the order pop an Edit Item Details overlay confirmed via its footer Update) → Process Movement → Worker Issue/Receipt ×2 (final receipt checks **Finalize Sample**) → Sample Receipt (Inhouse) → Sample Delivery. Unblocked 01-09-2026 (Worker Issue/Receipt sample bug fixed). Own state file e2e-b2b-sample-state.json |
| B2B Repair - Outsource - Delivery workflow (tests/e2e/repair-outsource-workflow, TC-B2B-RPO-01…04) | **All 4 steps passing headed** — Repair Registration (customer Luxurio, Ring soldering, Expec Add/Loss weights per the repair-wastage config, REP series) → Repair Issue outsource (Issue page Repair tab, vendor, grid keyed "repairKey.1") → Repair Receipt (Outsource + Invoice + repair-no item picks + Add) → Repair Delivery (customer → row → Submit). Grids show "REP-…" while saves return the series prefix — matched on the shared core. Own state file e2e-b2b-repair-outsource-state.json |
| B2B Repair - Inhouse Production workflow (tests/e2e/repair-inhouse-production-workflow, TC-B2B-RPI-01…08) | **All 8 steps passing headed** — Repair Registration (Bangle repair) → Repair Issue inhouse → Job Assignment (source "Repair" + Business Type B2B; NO Item Type select on this form) → Process Movement → Worker rounds (Casting receipt = item form: Production No → **Repair Finalize** → **Add** (not "Add Items") → row in grid → Submit) → Repair Receipt (grid row + Add) → Repair Delivery. Worker issue/receipt submits now VERIFY the save fired (a silent no-op receipt slipped through before). Own state file e2e-b2b-repair-inhouse-state.json |
| Metal Inward - Remodel workflow (tests/e2e/metal-inward-remodel-workflow, TC-RMD-01…03) | **All 3 steps passing headed** — Metal Inward (stock, vendor Luxurio — a catalog vendor is required for remodel, random invoice no) → Remodel Issue (/inv/app-issue-list Remodel tab: type/vendor/Inward/Metal Inward → row → "Add N" count-named button → Submit, RR## series) → Remodel Receipt (/inv/app-receipt-list Remodel tab: type/vendor/random invoice no/credit days → Receipt Selection Type **RC Number** → Issue Stock Source Inward → RR row → item-wise row pops the **Remodel Details overlay** (confirm via its Submit) → + Add → Submit). Own state file e2e-remodel-state.json |
| Inhouse Remodel Issue + Receipt workflow (tests/e2e/inhouse-remodel-issue-receipt-workflow, TC-IRM-01…07, `npm run test:inhouse-remodel`) | Inventory > Operations > Issue, FIRST tab (reads "Bandini Issue", heading "Inhouse Remodel Issue"; receipt = the FOURTH tab of Operations > Receipt since 02-12-2026): Metal Inward A → inhouse issue from the inward (Issue For Employee, Inhouse Remodel Type Resize, Employee Noah, Stock Source **Inward** → transaction type Metal Inward → row → Add → Submit) → Metal Inward B → Lot → Barcode (suja) → inhouse issue **TagWise** (Scan Type Tag Number → scan the tag → Add → Submit) → TC-IRM-07 Inhouse Remodel **Receipt** tag wise (Receipt Selection Type locked Tag Wise, Entry Mode Add Weight, scan the issued tag → details panel → + Add → Submit). **All 7 steps passing headed** (02-12-2026, receipt 1 once the Inhouse Remodel Receipt number series was configured on qa). Own state file e2e-inhouse-remodel-state.json |
| Report Builder - save test per transaction type (tests/e2e/report-builder-save-test-workflow, TC-RBT-00 / T-nn / S-nn / P-nn / A-nn / D-00..03 / I-01 / XL, `npm run test:report-builder`) | The jos-report-save-test skill as a chain (07-12-2026): Intelligence Engine > Report Builder (/app-report-dashboard; builders /app-report-builder?type=tabular|summary|pivot|analytics; dashboards /app-dashboard-builder; Intellegence Insights /app-reports-home). For EVERY transaction type (fixtures/report-builder-transaction-types.json, 95 on qa) in list order: **Tabular** (Column ReceiptNo / PayerType / ApprovalStatus / VendorName, Section BusinessUnit, Block Month, first column Count Records), then **Summary** (Group By BusinessUnit, Summarize ReceivedAmount Sum, top widget + Breakdown widget, Save; scenario 2 Generate, + Add Metric, metric widget with its pre-filled name, Update), **Pivot** (Row BusinessUnit, Column Month, Values ReceivedAmount), **Analytics** (X BusinessUnit, Y ReceivedAmount, chart type rotating Bar / Line / Area / Pie / Donut, Drill Down Month + a drill click + Reset) - each Generated, widget-named, named "<Type> - <Dataset without Report> - <Report Type> <DDMM>" (a taken name gets R2, R3 …: GetAllReportTemplate is asked first) and **saved** (POST ReportManagement/CreateReportManagementTemplate, toast "Done Saved successfully!", button turns Update, subtitle "… | Published"). Dataset rule: a dataset carrying the transaction type name, else Report Invoice Header, else the closest Header / Details set; missing default fields fall back to the first org dimension / time dimension / measure the dataset has (logged in Fields used). Fields are dropped with HTML5 drag events (mouse drags do nothing); Summary / Analytics list fields as .sidebar-item, Tabular / Pivot as .field-item. Then 3 dashboards (drag-and-drop of the run's widgets, renamed "JOS Report Save Test YYYY-MM-DD - n", Save, Saved tab, View Mode), Intellegence Insights (counts, every saved name searched, View on a sample, Select Modules) and the workbook reports/JOS Report Save Test YYYY-MM-DD.xlsx (tools/report-builder-xlsx.js: Summary / Results / Dashboards & Insights / Bug List / one sioniq-bug-report sheet per bug with its screenshot from bug-reports/report-builder/<date>/). Every issue (error / Data Not Found toasts, empty function lists, save failures, widget boxes unticked after a save, missing widgets or reports, View Mode problems) is a numbered RB-nnn bug with a screenshot; a failed item is logged and the chain moves on. REPORT_TYPES / REPORT_VIEWS / REPORT_SUFFIX / REPORT_RESUME=1 / REPORT_RETRIES / REPORT_INSIGHTS_VIEWS. Own state file e2e-report-builder-state.json + report-builder-run-<date>.csv |
| Metal Inward - Hallmark workflow (tests/e2e/metal-inward-hallmark-workflow, TC-HLM-01…03) | **All 3 steps passing headed, 3.0 min (was 4.4) on 19-09-2026** — Metal Inward (stock, vendor Luxurio, random invoice no) → Hallmark Issue (/inv/app-issue-list Hallmark tab: Hallmark Vendor + Stock Source Inward + From Transaction Type Metal Inward → inward row → "Add Items" → Submit) → Hallmark Receipt (/inv/app-receipt-list Hallmark tab: vendor + random invoice no + date → RC Number → issue row → Add → Submit). Own state file e2e-hallmark-state.json |
| Stone Inward - Certification workflow (tests/e2e/stone-inward-certification-workflow, TC-CRT-01…03) | **All 3 steps passing headed** — Stone Inward (stock, vendor RAJA, article Jerald, **Assorted Stock ticked** — ONLY assorted stone inwards are certification-eligible; alphanumeric random invoice) → Certification Issue (/inv/app-issue-list Certification tab: Jewellery Item Type Stone + Certification Vendor Ram + Stock Source Inward + From Transaction Type Stone Inward → inward row → Add → Submit, short g## series) → Certification Receipt (/inv/app-receipt-list Certification tab: Item Type + Vendor + **RC Number** + random invoice no/date + Issue Stock Source Inward (caption is a plain div — structural pick; dismiss the flatpickr calendar first) → issue rows → "Add Selected to Receipt" → Submit, cc## series). Own state file e2e-certification-state.json |
| Stone Assorting - Certification workflow (tests/e2e/stone-assorted-certification-workflow, TC-SAC-01…05) | **All 5 steps passing headed** — Stone Inward (RAJA/Jerald, NO assorted tick) → Stone Assorting Issue (/prc/app-stone-assorting-list via NAV SEARCH "stone as"; raw ng-selects without wrappers/labels: transaction type Stone Inward + purchase vendor RAJA → inward item row → assorter employee (Sioniquser##) → Add → Close → Next → Submit, permuted gg## series) → Stone Assorting Receipt (Receipt tab: employee → issue row by docCore → Add Items → Close → Submit, f## series) → Certification Issue (From Transaction Type **"Stone Assorting Receipt"** → receipt row by docCore → Add → Submit, g##) → Certification Receipt (RC Number → "Add Selected to Receipt" → Submit, cc##). Grids render series PERMUTED vs save responses — keyed via docCore(). Own state file e2e-assorted-cert-state.json |
| Stone Assorting - Certification TARE variant (tests/e2e/stone-assorted-certification-tare-workflow, TC-SACT-01…05) | **All 5 steps passing headed** — same chain entered "With Tare" (gross 76g / TARE 10g / net 66g). With Tare mode auto-sets+disables UOM and replaces the tare input with a "+" button opening the **Tare Weight Information** dialog (Item + Tare Weight Type — avoid "Per Pcs", it multiplies by piece count — + weight → Add Item → data-role=close-tare). Weights verified at every step via `expectInRow`: the assorting-issue Add Stone Details panel shows 76/10/66 (panel INPUT values captured — innerText misses them); **assorting consumes the tare** — from the assorting receipt onward stock carries net 66.000 as gross, tare 0.000, verified on the certification issue/receipt grids. Own state file e2e-assorted-cert-tare-state.json |
| Bullion Booking - Bullion Inward workflow (tests/e2e/bullion-booking-inward-workflow, TC-BBI-01…02) | **Both steps passing headed** — Bullion Booking (default tab of /prc/app-bullion-list: booking type Fix + vendor RAJA + Gold/Ring/Tendulkar + purity 91.6 + delivery/validity dates + DYNAMIC Booking Reference ID + **mandatory Advance Percentage** + gross 50 @ rate 15000 + reduce-tax checkbox with 2% (rate renders 14705.88 = 15000/1.02) → Add Items (summary-verified) → Submit, CreateBullionBooking, jjj## series) → Bullion Inward Generation Type "Bullion Booking" (vendor + random invoice + credit days + **hierarchy picks BEFORE the Booking ID typeahead — it stays "Type to search" until group/category/article are set** → booking back-fills rate/purity → item charge → Add Items → bill charge → Submit, CreateBullionInward). Own state file e2e-bullion-booking-state.json |
| Metal Inward - Process with Barcode or Lot = Yes (tests/e2e/metal-inward-barcode-lot-yes-workflow, TC-MIY-01…02) | **Both passing headed (24-09-2026)** — the new post-Submit prompt answered **Yes** opens the "Lot / Barcode" dialog (one select, "Lot or Barcode": Barcode | Lot). **Lot**: a "Lot Employee" select appears (Ubaid); the dialog's Submit saves the inward AND generates its lot in ONE call (the save body carries both numbers, e.g. M328 + NNN15). **Barcode**: one tag card per piece (Employee = login user, Gross Weight prefilled, optional OMS / Certificate / RFID / HUID / Remarks); Submit saves the inward, an auto-generated lot AND its tag(s) in one call (e.g. M329 + NNN16 + 2026-06-2300019). StockInwardBasePage.submitWithPostProcess({ mode, lotEmployee }) drives it; every other Metal Inward chain keeps answering No. Standalone tests, state file e2e-inward-yes-state.json |
| Job Work Direct - Metal Inward Yes to Lot - Barcode workflow (tests/not-implemented/jobwork-direct-inward-yes-lot-barcode-workflow, TC-JWD-IY-01…03) | **NOT IMPLEMENTED - parked out of every run (21-10-2026; steps 01-02 pass, 03 blocked by the app; RUN_NOT_IMPLEMENTED=1 to include)** — DIRECT outsource job work (RAJA, Tendulkar 91.60, 60 g) → jobwork-return Metal Inward answering "Process with Barcode or Lot?" **Yes → Lot** (Lot Employee Ubaid; inward + lot saved in ONE call, e.g. M677 + NN288) → Barcode Generation page for that lot as suja. The Barcode page refuses the auto-created lot with the toast "Please configure Wastage/Making before generating the barcode." (lots from the Lot Generation page tag fine) - raised with the team. Own state file e2e-jwd-inward-yes-state.json; shared steps in utils/inward-yes.js |
| B2B Order - Outsource - Metal Inward Yes to Lot - Barcode workflow (tests/not-implemented/b2b-order-outsource-inward-yes-lot-barcode-workflow, TC-B2B-OIY-01…04) | **NOT IMPLEMENTED - parked out of every run (21-10-2026; steps 01-03 pass, 04 blocked by the app; RUN_NOT_IMPLEMENTED=1 to include)** — B2B Order Booking (Making Type "Job Work", Luxurio, 350 g) → outsource Issue (RAJA) → jobwork-return Metal Inward **Yes → Lot** (e.g. M676 + NN287) → Barcode Generation page as suja: same "Please configure Wastage/Making" refusal on the auto-created lot. Own state file e2e-b2b-order-inward-yes-state.json |
| Order - Outsource - Metal Inward Yes to Lot - Barcode workflow (tests/not-implemented/order-outsource-inward-yes-lot-barcode-workflow, TC-OIY-01…04) | **NOT IMPLEMENTED - parked out of every run (21-10-2026; steps 01-03 pass, 04 blocked by the app; RUN_NOT_IMPLEMENTED=1 to include)** — Stock Order Booking (350 g) → outsource Issue (RAJA) → jobwork-return Metal Inward **Yes → Lot** (e.g. M678 + NN289) → Barcode Generation page as suja (Counter 1 / Sub Counter1): same "Please configure Wastage/Making" refusal on the auto-created lot. Own state file e2e-order-inward-yes-state.json |
| Retail Estimation - Advance - Transfer Out - Job Work - Lot - Barcode workflow (tests/retail/retail-estimation-transfer-jobwork-lot-barcode-workflow, TC-RET-01…08) | **All 8 steps passing headed (23-10-2026: TESTJun O24 → iiii7 → c147 → A123 → job work → M712 → NN321 → tag 2026-06-2700119)** — Cochin admin: Retail Operations > Operations > Estimations > Order (customer Aneesh Maradu, Business Type Retail, Transaction Type **Job Work**, Sales Executive Abc, Tendulkar 91.60 60 g metal only via "Add Item", Additional Charges, Submit; e.g. TESTJun O21) → Registrations > Advance Registration (Advance Type Order / Registration, Entry Type Estimation, Fetch, **Proceed to Payment**: Cash for the Balance Due, "+ Add Cash", Submit; iiii4) → Transfers > Transfer Out with Transaction Mode **Order** to Kakkanad (c144) → Kakkanad admin: Transfer In (From BU Cochin, Order, Accept; A120) → Procurement Issue outsource job work from the order (RAJA) → Metal Inward jobwork return answering **No** (M707) → Lot (the panel says "Location locked to Cochin", yet the lot is offered at the head office) → Barcode as **suja@Kakkanad** (Chain Counter KKD; suja no longer has a Cochin business unit, and admin is offered no vendors on the Barcode page - the barcode user needs a counter). POS "+" buttons only work after a FORM login (counter validation) - the Cochin steps clear the session cache first. New pages OrderEstimationPage / AdvanceRegistrationPage, TransfersPage.transferOutOrder / transferInOrder; state file e2e-retail-estimation-state.json |
| Metal Inward GRN - GRN Sales Invoice workflow (tests/e2e/metal-inward-grn-to-grn-sales-invoice-workflow, TC-GRN-01…06) | **All 6 steps passing headed (24-09-2026, first run)** — goods come in UNPRICED on a GRN inward and go out on a GRN-type B2B sales invoice: Metal Inward (Sub Transaction Type **GRN** first - it drives the vendor fetch; #invoiceNo is the "Voucher Number"; Stock / Direct, vendor **Luxurio**, purchaser Ajin G, 1 pc Tendulkar 91.60, 60 g, no item rate; "Process with Barcode or Lot?" → No) → Lot (employee Ubaid) → Barcode as suja (Stock) → Counter Allocation by LOT (vendor Luxurio, RFID kept) → Counter Accept (RFID row) → **B2B Metal Sales Invoice with Transaction Sub Type "GRN"** (customer RAJA + branch, Counter / Tag Wise, RFID scan; SSS##; b2bSalesInvoice({ subType: "GRN" })). Own state file e2e-grn-sales-state.json |
| Brand Inward - Sales Invoice workflow (tests/not-implemented/brand-inward-sales-invoice-workflow, TC-BSI-01…06) | **NOT IMPLEMENTED - parked out of every run** (steps 01-05 passed headed 24-09-2026; 06 blocked on the app) — Brand Inward (RAJA/Direct/Cochin, Gold/Ring/Amraa/Tendulkar, 10 pcs / 20 g / MRP 90000, no discount) → Lot (Item Type Brand, From Transaction Type Brand Inward) → Barcode as suja (Brand Name + Pricing Amount; a brand tag takes the WHOLE lot - one tag, 10 pcs; tag series 26-06-23####) → Counter Allocation by LOT (Item Type Brand - no Group Category select; the lot fetch names the tag and its RFID) → Counter Accept → **B2B sales invoice: no screen sells Brand stock** - /sls/app-invoice-setup has only the "Metal Invoice" tab and it answers "Tag not found" for the brand tag by RFID and tag number; Retail Operations has no sale screen. Open question for the QA lead. Own state file e2e-brand-sales-state.json |
| Stone Inward - Sales Invoice workflow (tests/not-implemented/stone-inward-sales-invoice-workflow, TC-SSI-01…06) | **NOT IMPLEMENTED - parked out of every run** (steps 01-05 passed headed 24-09-2026; 06 blocked on the app) — Stone Inward (RAJA/Direct, Jerald, Without Tare, Gram, **4 pcs / 6 g** - the "Stone Rule" approval rule holds any Stone Inward with Invoice Amount > 2,000,000 for user Prabhat and Lot Generation lists only APPROVED inwards; the old 5 pcs / 10 g recipe came to 2,260,000; return 5 %, **Assorted Stock** ticked) → Lot (Item Type Stone, From Transaction Type Stone Inward) → Barcode as suja (tag series RS#####) → Counter Allocation by LOT (Item Type Stone; RFID kept) → Counter Accept → **B2B sales invoice: "Tag not found"** - the only invoice screen is the "Metal Invoice" and it does not sell stone (same as Brand). Open question for the QA lead. Own state file e2e-stone-sales-state.json |
| Approval Issue - Approval Receipt - B2B Sales workflow (tests/e2e/approval-issue-receipt-sales-workflow, TC-AIR-01…08) | **All 8 steps passing headed (24-09-2026)** — TWO pieces go out on one approval, one comes back, the other is invoiced: Metal Inward (Stock/Direct, RAJA, **2 pcs** Tendulkar 91.60; pure rate 15000 after Add Item; "Process with Barcode or Lot?" → No) → Lot → Barcode as suja (**one save per piece** - a single save with pieces 2 makes ONE tag carrying 2 pieces) → **Counter Allocation by LOT** (Scan Type "Lot Number": Vendor + Lot Number multi-selects, virtual-scrolled list whose search filters nothing, then "Fetch Items"; the fetch answer's **RFIDs** are kept because TAG NUMBERS REPEAT on qa - the day series restarts under the pinned business date, and a tag-number scan once allocated a stranger's 122 g item) → Counter Accept (both RFID rows) → **Approval Issue** (/sls/view-b2b-approval-issue: Issue From Stock + Issue To Customer reveal Customer + **Customer Branch** (gates the tag lookup), Purpose Display, Salesman/Helper/Supervisor mandatory, Stock Source Counter, Issue Type Tag Wise, Scan Type **Rfid Number**, Enter stages each tag, then the "Metal weight" **Rate (₹/gm)** must be entered or Submit only flashes "Please enter the metal rate"; RC no LLLL##) → **Approval Receipt** of tag A (/sls/view-approval-receipt: Direct / Customer / Stock, Customer lists only customers holding approval stock, "Against RC No(s)" typeahead, Scan By Rfid Number, Received Tags : 1; RRRR##) → **Metal Invoice for tag B with Issue Type "Approval RC No"** (the RC select lists only approvals whose tags are still OUT at the customer; picking it loads the issued tags, tick tag B, "Add Selected" moves it into the invoice grid, metal rate, Submit; SSSS##; a "no active tax template" toast does not block the save). Why not receipt-then-invoice on ONE tag: a received tag is parked in the Default Stock Accept Counter - Counter Allocation, Tag Wise invoice and the RC list all refuse it (Counter Transfer "Return to Counter" exists as returnToCounter but the QA lead does not want it in the flow). Own state file e2e-approval-sales-state.json |
| Logistics - Goods Receipt - Sales workflow (tests/e2e/logistics-goods-receipt-sales-workflow, TC-LGS-01…08) | **All 8 steps passing headed** — Logistics Inward (/prc/view-logistics: DTDC + RAJA, DYNAMIC logistic/invoice/tracking numbers, Metal Gold/Ring/91.60, 120g seal / qty 5 / 100g / 20g stone; captions are plain text nodes → fillByCaption) → Goods Receipt (/prc/view-goods-receipt: Generation Type "Logistic Inward" + logistics RC + tare 2g via the "+" Tare dialog; gross 118 / net 98 verified) → Metal Inward (Purchase Type "Goods Receipt"; the GR pick does NOT auto-fill the item — entry data + gross-with-tare 118 manual, making charges defaults 1200) → Lot (NN##) → Barcode as suja (Stock Identity **"Stock"** for purchase inwards) → Counter Allocation (/sls/view-counter-allocation: Item Type/Group Category/Scan Type "Tag Number" + scan → Add → Submit, ccc##) → Counter Accept (/sls/view-counter-accept-reject: filter, row, Accept, AAA##) → B2B Metal Sales Invoice (/sls/app-invoice-setup B2B tab: Invoice + customer RAJA + branch + Stock Source Counter + Issue Type **"Tag Wise"** (Approval RC No switches modes) + tag into the "Tag Number" field then "+ Add" — the caption lookup must skip ng-select internals since Scan Type's VALUE is also "Tag Number"; SaveB2BSalesInvoice, SSSS##). Own state file e2e-logistics-sales-state.json |
| Metal Inward - Lot - Barcode - Purchase Return workflow (tests/e2e/metal-inward-purchase-return-workflow, TC-PRT-01…04) | **All 4 steps passing headed** — Metal Inward (stock/Direct, RAJA/Tendulkar 100g @ 6000) → Lot (NN##) → Barcode as suja (Stock Identity "Stock") → Purchase Return (/prc/view-purchase-return: Item Type Metal + Return Mode **Confirmed** + Sub Txn **Invoice** + Return Type **Original Vendor** + vendor RAJA + Stock Source **TagWise** + Scan Type **Tag Number** → tag into the scan field → staged row → Submit, CreatePurchaseReturn, wJune-AAA## series). Own state file e2e-purchase-return-state.json |
| Metal Inward - Direct Purchase Return workflow (tests/e2e/metal-inward-direct-purchase-return-workflow, TC-PRI-01…02) | **Both steps passing headed** — Metal Inward (stock/Direct, RAJA) → Purchase Return with Stock Source **Inward** (no lot/barcode): From Transaction Type "Metal Inward" auto-cascade + **RC No typeahead** (search the inward number) → row → Add → Submit (CreatePurchaseReturn, wJune-AAA## series). Own state file e2e-purchase-return-inward-state.json |
| Brand Inward - Lot - Barcode workflow (tests/e2e/brand-inward-lot-barcode-workflow, TC-BLB-01…03) | **All 3 steps passing headed** — Brand Inward (TC-BRIN-001 recipe: RAJA/Direct/Cochin, Gold/Ring/**Amraa**/Tendulkar, 10 pcs / 20g / MRP 90000, **NO discount** — the lot's amount (MRP×pcs) is capped at the inward's TAXABLE value, so any inward discount blocks Add To Lot; inward amount itself caps at 950000) → Lot Generation (Item Type **Brand** + From Transaction Type **Brand Inward**; no print preview offered on brand lots) → Barcode as suja (Item Type Brand, Stock Identity "Stock"; brand tags need **Brand Name** (controlname productBrandID) AND the Pricing **Amount** input — both silently block Submit when empty; tag series 26-06-22####). Own state file e2e-brand-lot-state.json |
| Stone Inward - Lot - Barcode workflow (tests/e2e/stone-inward-lot-barcode-workflow, TC-SLB-01…03) | **All 3 steps passing headed** — Stone Inward (RAJA/Jerald, **Assorted Stock ticked** — a plain stone inward is NOT lot-eligible; the tick exposes From Transaction Type "Stone Inward" on the lot form) → Lot Generation (Item Type **Stone** + From Transaction Type **Stone Inward**; no print preview on stone lots) → Barcode as suja (Item Type Stone, Stock Identity "Stock"; the stone barcode form has NO custom Description dropdowns — skipped when absent — and the editable weight is **Stone Gross Weight With Tare**, not "Gross Weight"; tag series RSbbbb#). Own state file e2e-stone-lot-state.json |
| Stone Assorting - Lot - Barcode workflow (tests/e2e/stone-assorted-lot-barcode-workflow, TC-SAL-01…05) | **All 5 steps passing headed** — plain Stone Inward (NO assorted tick) → Stone Assorting Issue → Stone Assorting Receipt → Lot Generation (Item Type Stone + From Transaction Type **Stone Assorting Receipt**) → Barcode as suja. The assorting-cycle route to a lot (vs TC-SLB's direct assorted-tick route). Own state file e2e-stone-assorted-lot-state.json |
| B2B Sample - Inhouse - Used In Production workflow (tests/e2e/b2b-sample-inhouse-usedinprod-workflow, TC-B2B-SUP-01…08) | **All 8 steps passing headed** — variant of the B2B sample inhouse chain with the **Used In Production** toggle ENABLED in BOTH places: the Add Sample panel on the B2B order (input#useInProduction, fillSampleItem sample.usedInProduction) AND the Sample Issue form (input#active, createSampleIssue usedInProduction) — both off by default. Full inhouse chain runs identically; verified at Worker Receipt (Casting) — the used-in-production sample was receivable and finalized there. Own state file e2e-b2b-sample-usedinprod-state.json |
| Customer Registration add (TC-CRM-CUST-01, tests/crm/customer-registration-add) | **Passing headed** — CRM > Operations > Customer Registration (/crm/customer-list), a 4-step wizard (Identity → Contact → Financial → Review). Individual customer: Title "Mr." + sequential all-alpha name (SioniqCustomerone/two/… via customer-counter.json — Name fields reject digits) + dynamic 10-digit mobile, Gender Male, dob/anniversary, Aadhar Card document (one demo image via direct setInputFiles — NO Browse click) with the type re-selected after Add Document, and the Communication **Address** block filled ZIP-CODE-FIRST (it cascades area/city/district/state/country; the "Door No / Street / Full Address" line filled too). Final action is **Register** (green ✓ glyph — matched by text). Verified: CreateCustomer save response + list view. Own counter file customer-counter.json |
| Process & Sub-Process add (TC-HRM-PROC-01…10, tests/hrm/process-subprocess-add) | **Passing headed** — HRM > Department > Process / Sub-Process (/hrm/department-setup), a TAB strip with a right-side **offcanvas** add form. **Data-driven from the QA lead's 3 Excel exports** (tests/hrm/department-process-data.js: 10 processes + 43 sub-processes, exact Material Issue/Receipt/Clearance triples, Process Type "CAD" only on Design And CAD). One test per process: adds the Process then all its Sub-Processes (linked via the `process` dropdown). Traps handled: **Escape closes the whole offcanvas** → Escape-free picks (close stray dropdowns by clicking a neutral spot); **Submit resets the form to blank instead of closing** → X clicked after each save; the **Material/Process Type selects render only after department+location are set**; **sub receipt/clearance controlnames are lowercase** (materialreceipt/materialclearance); a **No-Material parent auto-populates the sub's material fields** → skip-if-already-set. QA lead decisions: per-run suffix (exported names already exist), and sub-processes with a parent not in the process sheet are skipped (only "Burnout"→"Casting"; 42/43 created). Verified: CreateDepartmentProcess/CreateDepartmentSubProcess responses (sub carries parent departmentProcessID) + list view |
| Designation & Level add (TC-HRM-DSG-01 / TC-HRM-LVL-01, tests/hrm/designation-level-add) | **Both passing headed** — HRM > Department > Designation / Level tabs (/hrm/department-setup). Designation: name (dynamic) + short name + department + designationType (multi-select master, first option) → CreateDesignation. Level: department + designation (filtered by department) + level (e.g. "L1") + sort order → CreateDesignationLevel; the Level test creates its own designation prerequisite (the Level form has NO name field, so openAdd waits on the Submit button). Per-run unique suffix; verified by save response + list view |
| Procurement Processes add (TC-HRM-PRC-01…05, tests/hrm/procurement-process-add) | **All 5 passing headed** — HRM > Department > Process for the **Procurement** department with **Allow Sub Process = false** (no sub-processes): Transfer, Lot, Certification, Remodel, Hallmark at location Cochin. Separate file from the Production suite because the **Procurement process form has no Material / Process Type / Configuration fields** (those are Production-department-specific) — `fillProcess` sets materials only when they render. Per-run unique suffix; verified by CreateDepartmentProcess + list view |
| Order Booking add (TC-OB-001, tests/sales/order-booking-add) | **Passing headed** — the CreateOrderBooking 400 bug was fixed by dev (verified 30-08-2026) |
| B2B Order Booking add (TC-B2B-001, tests/sales/b2b-order-booking-add) | **Passing headed** — confirmed via TC-B2B-PRD-01 (same flow) on 31-08-2026 after the endpoint fix |

The five master tests live in ONE file in declaration order — that is the
only ordering both the CLI and the VS Code test runner honour. Each test is
independent and idempotent (skips what already exists, creates its employee
prerequisite when run alone); the counter in `sioniquser-counter.json` is
bumped only by the final assignment test. Run the whole iteration:

```bash
npx playwright test tests/masters --headed
```

Or a single page's add operation by its TC id:

```bash
npx playwright test -g "TC-USR-001" --headed
```
| Session cache (`LoginPage.ensureLoggedIn`) | **Working (19-09-2026)** — one form login per user@BU per 2 hours; every other test replays the cached token in ~3 s. See "Session cache" below |

### Environment gates (both solved, both required)

**1. Device Radar agent.** Login submits only after the app confirms the Device
Radar desktop agent on `http://127.0.0.1:5151/status`. The agent must be running
on the machine (check for a `DeviceRadar` process). Without it, a
`Device Radar Required` modal blocks login and no auth request is ever sent.
The headless shell cannot reach the agent at all — **run everything `--headed`**.

**2. Chrome Local Network Access permission.** Newer Chrome shows a per-site
prompt — "qa.sioniq.com wants to access other apps and services on this device" —
before allowing the 127.0.0.1 call. A fresh automation profile can never click
Allow, so `playwright.config.js` launches Chromium with
`--disable-features=LocalNetworkAccessChecks`. In your own Chrome, click Allow
once (or Settings → Privacy and security → Site settings → qa.sioniq.com →
Local network access → Allow).

### Session cache (fast login)

The auth token (`_SIONIQ_AUTH`) lives in **sessionStorage**, which Playwright's
`storageState` does not capture — so `global.setup.js` + the `chromium` project
never worked and every spec is a `*.noauth.spec.js` that logs in itself.

Since 19-09-2026 that login is cheap. Specs call
`await loginPage.ensureLoggedIn(creds)` (creds optional: `{ user, pwd, bu }`):

- First call for a user@BU logs in through the form (~10 s) and snapshots
  cookies + localStorage + sessionStorage to `auth/sessions/<user>-<bu>.json`.
- Every later call injects that snapshot into the fresh browser context via an
  init script and opens the landing route already authenticated (~3 s). Verified
  live: the JWT lives 120 minutes, does NOT rotate across navigations
  (`KeepAlive` returns no new token) and an older copy stays valid in a new
  context. The cache is refused 10 minutes before expiry.
- Mid-chain user switches (barcode as `suja`, tag transfers per BU) overwrite
  the page's storage in place — no logout/login round trip.
- If the app bounces a replay to `/login`, the cache is dropped and the form
  login runs — nothing to clean up by hand. Delete `auth/sessions/` to force
  fresh logins.

The Device Radar gate still applies to the ONE form login per user, so the
suite is still headed-only.

---

## Setup

```bash
npm install
```

```bash
npx playwright install chromium
```

Then copy `.env.example` to `.env` and fill it in. `.env` is gitignored — never
commit credentials, never hardcode them in a spec.

```
SIONIQ_URL=https://qa.sioniq.com
SIONIQ_USER=admin
SIONIQ_PWD=123
SIONIQ_BU=Kakkanad
```

Note: the PDF references `qa.sioniq.ai`; that host no longer resolves. The live
QA environment is `qa.sioniq.com`.

---

## Commands

```bash
npm run test:ui
```

| Command | What it does |
|---|---|
| `npm test` | Run everything |
| `npm run test:headed` | Watch it run in Chromium |
| `npm run test:ui` | UI mode — best for learning and for picking locators |
| `npm run auth` | Log in once and save the session to `auth/` |
| `npm run test:inward` | Just the Inward specs |
| `RUN_NOT_IMPLEMENTED=1 npx playwright test tests/not-implemented --project=no-auth` | Run the parked workflows the app cannot complete yet (Brand / Stone sales invoice); every normal run ignores tests/not-implemented |
| `npm run test:cadm` | Masters suite (new Sioniquser<N>: employee, user, smith, locker, mapping) and then the Concept-CAD-Material chain, which issues to that new worker |
| `npm run test:report-builder` | Report Builder save test for every transaction type (Tabular, Summary, Pivot, Analytics, dashboards, Intellegence Insights, Excel); `REPORT_TYPES="Account Receivable"` for one type, `npm run report-builder:xlsx` rebuilds the workbook from the state file |
| `npm run codegen` | Record clicks against QA, generates selectors |
| `npm run report` | Open the HTML report |
| `npm run trace -- test-results/<dir>/trace.zip` | Post-mortem a failure |
| `unzip test-results/<dir>/trace.zip -d /tmp/t && node tools/trace-summary.js /tmp/t` | Where did the time go? Lists every action over 1 s, idle gaps and slow API calls from a trace (run with `--trace on` for a passing test) |

Filter to one case by its TC ID:

```bash
npx playwright test -g "TC-LOGIN-003"
```

---

## Layout

```
playwright.config.js     baseURL, timeouts, projects, reporters
.env                     credentials (gitignored)
fixtures/
  test-fixtures.js       import { test, expect } from here - page objects arrive built
pages/
  BasePage.js            ng-select helpers, loader waits, clickAndWaitForApi, toasts
  LoginPage.js           login form + Device Radar gate handling   [verified]
  BaseInwardPage.js      header / detail grid / totals / save      [selectors unconfirmed]
  MetalInwardPage.js     Metal Inward specifics                    [selectors unconfirmed]
tests/
  global.setup.js        logs in once -> auth/admin-cochin.json
  auth/login.noauth.spec.js    login suite                         [passing]
  inward/metal-inward.spec.js  Inward suite                        [skipped]
utils/
  ng-select.js           select / read / clear / enumerate ng-select dropdowns
  unique.js              unique invoice + reference numbers, dates, weights
  env.js                 validated env vars
  session-cache.js       per-user@BU login snapshots replayed by ensureLoggedIn
auth/                    saved storageState + sessions/ cache (gitignored)
```

### Projects

Three, in `playwright.config.js`:

- **`no-auth`** — specs matching `*.noauth.spec.js`. No saved session, no dependency
  on `setup`, so the login screen itself is testable and the suite still runs while
  authentication is broken.
- **`setup`** — runs `global.setup.js`, writes `auth/admin-cochin.json`.
- **`chromium`** — everything else, starting from that saved session.

Serial by default (`workers: 1`): Sioniq shares voucher and reference series
across a business unit, so parallel workers collide on document numbering.

---

## Environment facts verified live

- **App changes seen on 23-09-2026 (evening deploy):** the Metal Inward ITEM form lost its per-item "Rate" input - after Add Item a per-metal strip ("Pure Weight" / "Rate" / "Metal Amount") renders and Next / Submit stay silent while that Rate is empty (StockInwardBasePage.addItem enters the PURE rate there - 15000 per the QA lead, 24-09-2026, see PURE_RATE); since 24-09 Metal Inward's Submit first asks "Process with Barcode or Lot?" and the wizards answer **No** (lot and barcode stay separate steps); the Lot Generation item panel lost its Business Unit select (location filter change) and gained more env-configured description dropdowns (LotGenerationPage picks Business Unit only when present and fills empty mandatory selects); the B2B invoice tab is named "Metal Invoice" and its scan commits on Enter; Approval Issue / Receipt scans need the Customer Branch and the "Metal weight" Rate (₹/gm). Barcode TAG NUMBERS REPEAT on qa (day series under the pinned business date 23/06/2026) - key tag-wise screens by lot or RFID (see the Approval chain row).

- Login inputs have **no `<label>` elements** — only `id` + placeholder. So
  `page.getByLabel('Username')` does **not** work here, contrary to the PDF snippet.
  Use `#username` / `#password`.
- The submit button reads **"Log In"**, not "Login".
- Business Unit is `ng-select#location`. Its options load from
  `GetLocationByLoginUser`, fired when the **username field loses focus** — the
  `.blur()` call in `LoginPage.login()` is load-bearing.
- BU options for `admin`: Aluva, Palakkad, Trivendrum, Cochin.
- `ng-select` is not a native `<select>`. `loc.selectOption()` silently does
  nothing on it — always go through `utils/ng-select.js`.
- The app sets `body { zoom: 0.9 }`, so full-page screenshots read small. Prefer
  element-scoped shots (`BasePage.shot(name, locator)`).

---

## Finishing the Inward layer

Once login works:

1. `npm run auth`
2. `npm run codegen`, navigate to Metal Inward, harvest the real selectors.
3. Replace the placeholder locators in `pages/BaseInwardPage.js` and
   `pages/MetalInwardPage.js`, and the `route` / `apiPattern` in the latter.
4. Change `test.describe.skip` to `test.describe` in
   `tests/inward/metal-inward.spec.js`.
5. For the other four Inward screens, subclass `BaseInwardPage` the way
   `MetalInwardPage` does — they share roughly 70% of the DOM.

Ask dev for `data-testid` attributes on the Inward fields. It is the single
highest-leverage change for the stability of this suite.

---

## Checklist for every NEW add-operation spec

Mandatory (QA lead directive) — every new page's add spec includes all of these:

1. **Login** only via the shared `LoginPage.login()` (self-healing field checks built in).
2. **Spinner guard** before clicking Add (`waitForSpinner()` — the transparent
   ngx-spinner overlay swallows clicks).
3. **Dropdowns** only via the retrying `pick()` / `pickByLabel()` helpers.
4. **Unique per-run data** (`utils/unique.js`); watch length limits (short names
   truncate at 5 chars) and character filters (digits/hyphens rejected on some fields).
5. **Verify Add Item registered** via the summary panel or grid — never trust the click.
6. **Verify Submit via the save response** — capture the POST, assert the success
   body, and fail loudly when no request fires (silent block = app bug to surface).
7. **Verify the record in the list view** after save — `verifyRowInList(<doc no>)`.
8. **Upload files** from `Demo files folder` via `utils/demo-files.js`, injected
   straight into `input[type=file]` (no Browse popup).
9. **Verify the print template** when the post-save Print dialog offers Preview —
   `verifyPrintPreview({screenshot})` opens it, asserts a report surface actually
   rendered (inline offcanvas or popup), and throws when the template is broken.

## Conventions

- `await` **every** `expect(locator)`. A missing `await` is a silent false pass.
- Prefer `getByTestId` / `getByRole`. Never XPath.
- **Zero `waitForTimeout` of a second or more.** Wait on a response
  (`clickAndWaitForApi`) or an assertion; where the app gives no signal, use
  `this.settle(ms)` from `BasePage` — it returns as soon as no request is in
  flight, the network has been quiet for 600 ms and the ngx-spinner overlay is
  gone, and only ever waits the full `ms` when the app is still busy. 223 fixed
  sleeps were converted on 19-09-2026 (chain time -35%). Sub-second animation
  sleeps are fine.
- **Bound every tolerated probe.** `x.isChecked().catch(...)`, `.textContent()`,
  `.click().catch(...)` on an element that may not exist auto-wait the FULL
  15 s action timeout before the catch fires. Pass a short timeout
  (`{ timeout: 2_000 }`) or guard with `count()` first. Five of those cost one
  metal inward 75 s.
- **Picks verify themselves.** `pick()` / `pickByLabel()` confirm the chosen
  label landed in `.ng-value`, wait the cascade out and re-pick if a downstream
  reload cleared it (article → purity does this ~1 s after the click).
- **Long dropdowns are virtual-scrolled.** Only the first ~12 options exist in
  the DOM, so an option further down "never appears". `pick()` / `pickByLabel()`
  type the option text from their second attempt on, which filters it into the
  rendered window. Other test runs keep growing these lists (HRM process specs
  add suffixed processes, master specs add Sioniquser<N> employees) - a name
  that used to be near the top will not stay there.
- **Barcode tags never ask for more than the lot holds.** The Barcode form's
  summary panel shows "Lot Weight :" and "Lot Pcs :"; `generateTag` caps the
  requested gross weight and the pre-filled Pieces (the form defaults to 10)
  to those, because a heavier or larger tag makes Submit fail SILENTLY (an
  inline "Pcs exceeds Lot Pcs" alert, no request). If the alert stays even at
  the lot's own count, the lot was already tagged in an earlier run - the
  step fails with that message instead of a blind Submit. Run the lot step
  first.
- **Production grids key rows by the Production No (J-series).** Job Finalize's
  "Job No." column and the Worker Issue grid hold J413.1, not the job work no
  P210 (probe 21-09-2026). Every production chain's `rowKey()` returns BOTH
  `[jobWorkNo, productionNo]`; the row matcher accepts the array.
- **Inward items go through `addItem()`**, never a bare `addItemBtn.click()`:
  the click is a silent no-op while pricing recomputes or a control is invalid,
  so the summary's piece count is verified and the click retried.
- **App changes of Sept 2026 handled in the wizard base:** mandatory custom
  product-description dropdowns on the item step of EVERY inward form - metal,
  brand, stone and the jobwork-return item (`fillMandatoryEmptySelects` lives
  in `StockInwardBasePage` and runs inside each `fillItem` / `addJobworkItem`),
  renamed tabs matched by regex ("B2B", "Remodel Issue" / "Remodel Receipt",
  "HallMark Issue"), the empty "Pure Rate" input on Review & Submit
  (`fillPureRateIfEmpty` runs inside `submit()`), and a Submit that fires no
  request within 25 s logs the invalid controls and clicks once more.
- One behaviour per test.
- Tests must pass when run alone with `-g`.
- Unique invoice / reference number per run — use `utils/unique.js`, or duplicate
  validation blocks the second execution.
- Never type into an auto-calculated field. Read it and verify the arithmetic
  with `toBeCloseTo(value, 3)`.
- Assertions live in specs, never inside a page object.
- Name specs with the TC ID. `results.json` then maps cleanly into the 5-sheet
  Excel test-report workbook.

---

## OneDrive note

This project lives in a OneDrive-synced folder, so `node_modules/` (~5k files)
gets sync churn and can hit file locks mid-install. If npm or a test run fails
oddly, pause OneDrive sync, or exclude this folder via
*OneDrive → Settings → Account → Choose folders*. Moving the project to a local
path and keeping only the source in OneDrive avoids it entirely.
