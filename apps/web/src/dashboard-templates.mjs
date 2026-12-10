const dateFields = ["date", "day", "created at", "timestamp", "تاریخ", "روز"];
const categoryFields = ["category", "type", "segment", "دسته", "دسته بندی", "نوع"];
const amountFields = ["amount", "total", "value", "مبلغ", "مقدار"];

export const dashboardTemplates = [
  { id: "blank", name: "Start from data", description: "Suggest charts from the columns in your file." },
  { id: "sales", name: "Sales", description: "Track revenue, sales trends and best-performing products.",
    measure: ["revenue", "sales amount", "net sales", "sales", "درآمد", "مبلغ فروش", "فروش"], group: ["product", "region", "محصول", "منطقه"], date: ["order date", "sale date"] },
  { id: "expenses", name: "Expenses", description: "Track spending over time and compare expense categories.",
    measure: ["expense amount", "expense", "cost", "spend", "هزینه", "مبلغ هزینه"], group: ["expense category", "department", "vendor", "نوع هزینه", "واحد"], date: ["expense date", "payment date"], table: true },
  { id: "cash-flow", name: "Cash flow", description: "Track recorded cash movements over time.",
    measure: ["net cash flow", "cash flow", "transaction amount", "جریان نقدی"], group: ["direction", "account", "حساب"], date: ["transaction date"], table: true },
  { id: "inventory", name: "Inventory", description: "Compare stock quantities by product or location.",
    measure: ["stock quantity", "on hand", "stock", "quantity", "موجودی", "تعداد"], group: ["warehouse", "product", "location", "انبار", "محصول"], date: ["snapshot date"], average: true, table: true },
  { id: "marketing", name: "Marketing campaigns", description: "Compare campaign results across channels.",
    measure: ["conversions", "clicks", "campaign spend", "conversions count", "تبدیل", "کلیک"], group: ["channel", "campaign", "کانال", "کمپین"], date: ["campaign date"] },
  { id: "customers", name: "Customers and leads", description: "Count customer or lead records by time and segment.",
    count: true, group: ["lead stage", "customer segment", "acquisition channel", "مرحله", "کانال"], date: ["signup date", "lead date", "تاریخ ثبت نام"] },
  { id: "support", name: "Support tickets", description: "Count incoming tickets by time, status or priority.",
    count: true, group: ["priority", "issue type", "status", "اولویت", "وضعیت"], date: ["opened at", "ticket date"], table: true },
  { id: "projects", name: "Projects and tasks", description: "Count work items by status, team or project.",
    count: true, group: ["status", "project", "team", "وضعیت", "پروژه"], date: ["due date", "start date", "سررسید"], table: true },
  { id: "people", name: "People and hiring", description: "Count hiring records by department or stage.",
    count: true, group: ["department", "role", "stage", "واحد", "مرحله"], date: ["hire date", "application date", "تاریخ استخدام"] },
  { id: "surveys", name: "Surveys and feedback", description: "Compare average scores across groups.",
    measure: ["score", "rating", "satisfaction", "امتیاز", "رضایت"], group: ["question", "segment", "پرسش"], date: ["response date"], average: true, table: true },
  { id: "operations", name: "Operations and delivery", description: "Compare delivery or processing times.",
    measure: ["duration", "delivery time", "processing time", "lead time", "مدت", "زمان تحویل"], group: ["location", "carrier", "team", "موقعیت", "تیم"], date: ["delivery date"], average: true, table: true },
  { id: "web", name: "Website analytics", description: "Track visits and compare pages or traffic sources.",
    measure: ["sessions", "visits", "pageviews", "users", "بازدید"], group: ["page", "channel", "source", "صفحه", "کانال"] },
  { id: "subscriptions", name: "Subscriptions", description: "Track subscription values by plan and time.",
    measure: ["mrr", "subscription revenue", "subscription amount", "درآمد اشتراک"], group: ["plan", "status", "طرح", "وضعیت"], date: ["billing date", "period"], table: true },
];

const templateSamples = {
  blank: ["Date,Category,Sales", ["Software,120", "Software,180", "Services,90", "Services,150"]],
  sales: ["order_date,product,revenue", ["Desk lamp,120", "Notebook,180", "Desk lamp,240", "Notebook,90"]],
  expenses: ["expense_date,expense_category,expense_amount", ["Travel,80", "Supplies,100", "Travel,140", "Supplies,60"]],
  "cash-flow": ["transaction_date,direction,net_cash_flow", ["Inflow,1800", "Outflow,-600", "Inflow,1200", "Outflow,-450"]],
  inventory: ["snapshot_date,warehouse,stock_quantity", ["North,32", "South,64", "North,48", "South,58"]],
  marketing: ["campaign_date,channel,conversions", ["Paid search,32", "Email,18", "Paid search,46", "Email,24"]],
  customers: ["signup_date,lead_stage", ["Qualified", "New", "Qualified", "Converted"]],
  support: ["opened_at,priority", ["High", "Normal", "Normal", "Urgent"]],
  projects: ["due_date,status", ["In progress", "Done", "In progress", "Planned"]],
  people: ["hire_date,department", ["Operations", "Product", "Operations", "Support"]],
  surveys: ["response_date,question,score", ["Ease of use,4", "Support,5", "Ease of use,3", "Support,4"]],
  operations: ["delivery_date,location,duration", ["North,28", "South,45", "North,32", "South,38"]],
  web: ["date,page,sessions", ["Home,180", "Pricing,90", "Home,230", "Pricing,110"]],
  subscriptions: ["billing_date,plan,mrr", ["Starter,120", "Pro,310", "Starter,150", "Pro,340"]],
};
const sampleDates = ["2026-01-10", "2026-02-12", "2026-02-15", "2026-03-01"];

export function dashboardTemplateSample(id) {
  const [header, rows] = templateSamples[id];
  return [header, ...rows.map((row, index) => `${sampleDates[index]},${row}`), ""].join("\n");
}

const normalize = value => value.normalize("NFKC").toLowerCase().replaceAll("ي", "ی").replaceAll("ك", "ک")
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function templateDefaults(template, columns) {
  function pick(type, aliases, onlyUnambiguous = false) {
    const candidates = columns.filter(column => column.type === type);
    const indexed = new Map(candidates.map(column => [normalize(column.name), column.name]));
    for (const alias of aliases) {
      const match = indexed.get(normalize(alias));
      if (match) return match;
    }
    return (!onlyUnambiguous || candidates.length === 1) ? candidates[0]?.name ?? "" : "";
  }
  const date = pick("date", [...(template.date ?? []), ...dateFields]);
  const category = pick("text", [...(template.group ?? []), ...categoryFields]);
  const amount = template.count ? "" : pick("numeric", [...(template.measure ?? []), ...amountFields], template.id !== "blank");
  return {
    date, category, amount,
    calculation: amount ? (template.average ? "avg" : "sum") : "count",
    cards: ["total", ...(date ? ["trend"] : []), ...(category ? ["comparison"] : []), ...(template.table ? ["table"] : [])],
  };
}
