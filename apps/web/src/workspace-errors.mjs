const persianErrors = {
  "Could not read this public GitHub manifest at the specified commit.": "خواندن فایل عمومی manifest از کامیت مشخص‌شده در گیت‌هاب ممکن نشد.",
  "This metric is awaiting approval.": "این سنجه در انتظار تأیید است.",
  "Metric not found.": "سنجه پیدا نشد.",
  "Keep the current grouped or scalar output shape.": "نوع خروجی فعلی، گروه‌بندی‌شده یا تک‌مقداری، را حفظ کنید.",
  "Enter a repository-relative file path.": "مسیر فایل را نسبت به ریشهٔ مخزن وارد کنید.",
  "Review the pending revision before proposing another.": "پیش از پیشنهاد نسخهٔ تازه، نسخهٔ در انتظار را بازبینی کنید.",
  "This metric revision is no longer pending.": "این نسخه دیگر در انتظار بازبینی نیست.",
  "The metric changed. Reload it before proposing a revision.": "سنجه تغییر کرده است. پیش از پیشنهاد نسخه، فهرست را تازه کنید.",
  "Several metrics have this name. Select one from the metric suggestions.": "چند سنجه با این نام وجود دارند. یکی را از پیشنهادهای سنجه انتخاب کنید.",
  "No compatible simple dbt metrics were found.": "سنجهٔ سادهٔ سازگاری در فایل dbt پیدا نشد.",
  "Choose a valid dbt manifest JSON file.": "یک فایل JSON معتبر از manifest پروژهٔ dbt انتخاب کنید.",
  "Choose a dbt manifest up to 10 MB.": "یک فایل manifest حداکثر ۱۰ مگابایتی انتخاب کنید.",
  "ClickHouse declined the connection or query permissions.": "ClickHouse اتصال یا مجوز اجرای کوئری را رد کرد.",
  "ClickHouse could not execute the query. Check the SQL, table permissions, and connection settings.": "ClickHouse نتوانست کوئری را اجرا کند. متن کوئری، مجوز جدول و تنظیمات اتصال را بررسی کنید.",
  "Enter a valid ClickHouse host.": "نشانی میزبان معتبری برای ClickHouse وارد کنید.",
  "Use named SQL parameters on ClickHouse.": "برای ClickHouse از پارامترهای نام‌دار SQL استفاده کنید.",
  "Query stages and drill-through require PostgreSQL.": "مراحل کوئری و نمایش جزئیات به PostgreSQL نیاز دارند.",
  "This question is unavailable under your data policy.": "این کوئری طبق سیاست دسترسی شما در دسترس نیست.",
  "Choose a viewer with access to this data source.": "مشاهده‌گری را انتخاب کنید که به این منبع داده دسترسی دارد.",
  "Choose valid columns from this PostgreSQL table.": "ستون‌های معتبری از جدول PostgreSQL انتخاب کنید.",
  "Choose a viewer with access to this collection.": "مشاهده‌گری را انتخاب کنید که به این مجموعه دسترسی دارد.",
  "Enter an HTTPS portal origin without a path.": "نشانی مبدأ HTTPS پورتال را بدون مسیر وارد کنید.",
  "This dashboard link is unavailable.": "این لینک داشبورد در دسترس نیست.",
  "Dashboard not found.": "داشبورد پیدا نشد.",
  "Dashboard view not found.": "نمای داشبورد پیدا نشد.",
  "A dashboard with that name already exists.": "داشبوردی با این نام وجود دارد.",
  "Enter a view name.": "نام نما را وارد کنید.",
  "This question is already on another dashboard.": "این کوئری در داشبورد دیگری قرار دارد.",
  "An item refers to an unknown dashboard.": "یکی از موارد به داشبوردی ناموجود ارجاع می‌دهد.",
  "Choose a supported category column.": "ستون مناسبی برای دسته‌بندی انتخاب کنید.",
  "Choose a numeric measure column.": "برای سنجه یک ستون عددی انتخاب کنید.",
  "Enter a chart name.": "نام نمودار را وارد کنید.",
  "Choose a dashboard from a shared collection.": "داشبوردی از یک مجموعهٔ اشتراکی انتخاب کنید.",
  "DataMoon could not complete the request.": "DataMoon نتوانست درخواست را کامل کند.",
  "Email or password is incorrect.": "ایمیل یا رمز عبور نادرست است.",
  "Sign in to continue.": "برای ادامه وارد حساب شوید.",
  "Current password is incorrect.": "رمز عبور فعلی نادرست است.",
  "New passwords do not match.": "رمزهای عبور جدید یکسان نیستند.",
  "Manage your password with your identity provider.": "رمز عبور را در سامانهٔ ارائه‌دهندهٔ هویت مدیریت کنید.",
  "PostgreSQL rejected the username or password.": "PostgreSQL نام کاربری یا رمز عبور را نپذیرفت.",
  "MySQL rejected the username or password.": "MySQL نام کاربری یا رمز عبور را نپذیرفت.",
  "Enable TLS verification for this MySQL connection.": "برای این اتصال MySQL، اعتبارسنجی TLS را فعال کنید.",
  "The MySQL database does not exist.": "پایگاه دادهٔ MySQL وجود ندارد.",
  "The database does not exist.": "پایگاه داده وجود ندارد.",
  "The query exceeded the execution time limit.": "زمان اجرای کوئری از حد مجاز گذشت.",
  "Could not reach the database. Check the hostname, port, and network.": "اتصال به پایگاه داده ممکن نشد. میزبان، درگاه و شبکه را بررسی کنید.",
  "This connection runs queries in read-only mode.": "این اتصال کوئری‌ها را در حالت فقط‌خواندنی اجرا می‌کند.",
  "You do not have access to this file.": "به این فایل دسترسی ندارید.",
  "You do not have access to this collection.": "به این مجموعه دسترسی ندارید.",
  "You do not have access to this source.": "به این منبع داده دسترسی ندارید.",
  "File upload permission is required.": "برای این کار به مجوز بارگذاری فایل نیاز دارید.",
  "Question not found.": "کوئری پیدا نشد.",
  "Dashboard card not found.": "کارت داشبورد پیدا نشد.",
  "Account not found.": "حساب پیدا نشد.",
  "Account or group not found.": "حساب یا گروه پیدا نشد.",
  "AI chat account not found.": "حساب گفت‌وگو با هوش مصنوعی پیدا نشد.",
  "AI chat is disabled for this account.": "گفت‌وگو با هوش مصنوعی برای این حساب غیرفعال است.",
  "AI is disabled for this workspace.": "هوش مصنوعی برای این فضای کاری غیرفعال است.",
  "Workspace policy allows SQL drafts only.": "سیاست فضای کاری فقط ساخت پیش‌نویس SQL را مجاز می‌داند.",
  "Workspace policy blocks sharing query results with OpenRouter.": "سیاست فضای کاری اجازهٔ اشتراک نتیجهٔ کوئری با OpenRouter را نمی‌دهد.",
  "Enter a valid OpenRouter API key.": "کلید API معتبر OpenRouter را وارد کنید.",
  "Enter a valid OpenRouter model ID.": "شناسهٔ معتبر مدل OpenRouter را وارد کنید.",
  "Connect your OpenRouter API key first.": "ابتدا کلید API حساب OpenRouter را متصل کنید.",
  "Enter your OpenRouter API key first.": "ابتدا کلید API حساب OpenRouter را وارد کنید.",
  "Enter an OpenRouter model ID such as openrouter/auto.": "شناسهٔ یک مدل OpenRouter مانند openrouter/auto را وارد کنید.",
  "Start date must be on or before end date.": "تاریخ شروع باید پیش از تاریخ پایان یا برابر با آن باشد.",
  "Enter a single email address.": "فقط یک نشانی ایمیل وارد کنید.",
  "Enter a collection name.": "نام مجموعه را وارد کنید.",
  "Enter a name for the new collection.": "نام مجموعهٔ جدید را وارد کنید.",
  "Enter a dashboard name.": "نام داشبورد را وارد کنید.",
  "Enter a display name.": "نام نمایشی را وارد کنید.",
  "Enter a group name.": "نام گروه را وارد کنید.",
  "Enter a workspace name.": "نام فضای کاری را وارد کنید.",
  "Enter a transform name.": "نام تبدیل را وارد کنید.",
  "Enter a connection name, host, database, and username.": "نام اتصال، میزبان، پایگاه داده و نام کاربری را وارد کنید.",
  "Choose a valid time zone.": "منطقهٔ زمانی معتبری انتخاب کنید.",
  "Choose a valid first run time.": "زمان معتبری برای اولین اجرا انتخاب کنید.",
  "Choose a tab name other than Overview.": "نامی به‌جز «نمای کلی» برای زبانه انتخاب کنید.",
  "Choose a dashboard tab name other than Overview.": "نامی به‌جز «نمای کلی» برای زبانهٔ داشبورد انتخاب کنید.",
  "A dashboard tab with that name already exists.": "زبانه‌ای با این نام از قبل در داشبورد وجود دارد.",
  "The dashboard changed. Reload it before saving the layout.": "داشبورد تغییر کرده است. پیش از ذخیرهٔ چیدمان، آن را دوباره بارگذاری کنید.",
  "A card moved to another tab. Reload the dashboard before saving.": "یک کارت به زبانه‌ای دیگر منتقل شده است. پیش از ذخیره، داشبورد را دوباره بارگذاری کنید.",
  "This question changed. Reopen its filter settings before saving.": "این کوئری تغییر کرده است. پیش از ذخیره، تنظیمات فیلتر آن را دوباره باز کنید.",
  "Choose tabs from this dashboard.": "زبانه‌ها را از همین داشبورد انتخاب کنید.",
  "Choose a bar or line chart.": "یک نمودار ستونی یا خطی انتخاب کنید.",
  "Choose different dashboard filters.": "فیلترهای متفاوتی از داشبورد انتخاب کنید.",
  "Choose a named filter used by another dashboard card.": "فیلتری نام‌دار را انتخاب کنید که در کارت دیگری از داشبورد استفاده شده است.",
  "This card is unavailable for cross-filtering.": "این کارت برای فیلتر کردن نمودارهای دیگر در دسترس نیست.",
  "This table is no longer in the synced catalog.": "این جدول دیگر در فهرست همگام‌شده وجود ندارد.",
  "This source has no synced tables. Sync its metadata first.": "این منبع جدول همگام‌شده‌ای ندارد. ابتدا فرادادهٔ آن را همگام کنید.",
  "This feature requires a PostgreSQL connection. Use SQL questions for MySQL.": "این قابلیت به اتصال PostgreSQL نیاز دارد. برای MySQL از کوئری‌های SQL استفاده کنید.",
  "The chart could not be exported.": "دریافت خروجی نمودار ممکن نشد.",
  "The download failed.": "دریافت فایل ناموفق بود.",
  "Choose a non-empty CSV file.": "یک فایل CSV غیرخالی انتخاب کنید.",
  "Save the CSV using UTF-8 encoding.": "فایل CSV را با کدگذاری UTF-8 ذخیره کنید.",
  "The CSV contains a null character.": "فایل CSV یک نویسهٔ تهی دارد.",
  "The CSV needs a header and at least one data row.": "فایل CSV باید سرستون و حداقل یک ردیف داده داشته باشد.",
  "Column names must be unique.": "نام ستون‌ها باید یکتا باشد.",
  "Choose text columns present in the file.": "ستون‌های متنی را از همین فایل انتخاب کنید.",
  "Paste a Google Sheets link.": "پیوند Google Sheets را جای‌گذاری کنید.",
  "Paste a Google Sheets spreadsheet link from docs.google.com.": "پیوند فایل Google Sheets را از دامنهٔ docs.google.com وارد کنید.",
  "Choose a valid private spreadsheet.": "یک فایل خصوصی معتبر انتخاب کنید.",
  "Private file dashboards cannot be shared.": "داشبوردهای فایل‌های خصوصی قابل اشتراک نیستند.",
  "Private uploads support files only.": "برای بارگذاری خصوصی فقط فایل پذیرفته می‌شود.",
  "Invitation email is unavailable until SMTP is configured.": "تا زمانی که SMTP تنظیم نشود، ارسال ایمیل دعوت‌نامه ممکن نیست.",
  "SMTP is not configured.": "SMTP تنظیم نشده است.",
  "Administrators already have full access.": "مدیران از قبل دسترسی کامل دارند.",
  "Initial setup is available only in local mode.": "راه‌اندازی اولیه فقط در حالت محلی در دسترس است.",
  "Choose a model from the selected source.": "یک مدل از منبع انتخاب‌شده انتخاب کنید.",
  "Choose either a SQL statement or one saved model.": "یک دستور SQL یا یک مدل ذخیره‌شده انتخاب کنید.",
  "Choose a saved question and numeric result column.": "یک کوئری ذخیره‌شده و یک ستون عددی از خروجی آن انتخاب کنید.",
  "A question must contain one query definition.": "هر کوئری باید دقیقاً یک تعریف داشته باشد.",
  "Use named SQL parameters on MySQL.": "در MySQL از پارامترهای نام‌دار SQL استفاده کنید.",
  "Use named parameters or positional parameters in a query.": "در هر کوئری فقط از یکی از دو نوع پارامتر نام‌دار یا ترتیبی استفاده کنید.",
  "Close the SQL block comment before continuing.": "پیش از ادامه، بلوک توضیح SQL را ببندید.",
  "Close the quoted SQL text before continuing.": "پیش از ادامه، نقل‌قول متن SQL را ببندید.",
  "Close the dollar-quoted SQL text before continuing.": "پیش از ادامه، متن SQL با جداکنندهٔ دلار را ببندید.",
  "The alert column is missing from the query result.": "ستون هشدار در نتیجهٔ کوئری وجود ندارد.",
  "CSV storage is managed by DataMoon.": "محل نگهداری داده‌های CSV را DataMoon مدیریت می‌کند.",
  "Enter a term and a definition.": "اصطلاح و تعریف آن را وارد کنید.",
  "Enter SQL for the snippet.": "متن SQL قطعه‌کد را وارد کنید.",
  "Models use SQL without dashboard parameters.": "SQL مدل‌ها از پارامترهای داشبورد استفاده نمی‌کند.",
  "The saved metric is unavailable on this source.": "سنجهٔ ذخیره‌شده در این منبع در دسترس نیست."
};

/** Localize display text without changing server responses or stored diagnostics. */
export function persianErrorText(message) {
  if (typeof message !== "string" || !message) return message;
  if (Object.hasOwn(persianErrors, message)) return persianErrors[message];
  if (/[\p{Script=Arabic}]/u.test(message)) return message;

  if (/\b(?:failed to fetch|networkerror|load failed|fetch failed)\b/i.test(message)) {
    return "ارتباط با سرور برقرار نشد. اتصال شبکه را بررسی کنید و دوباره تلاش کنید.";
  }
  if (/\b(?:syntax error|sql syntax)\b/i.test(message)) {
    return "دستور SQL خطای نحوی دارد. متن کوئری را بررسی کنید.";
  }
  if (/\b(?:column|relation|table)\b.*\b(?:does not exist|not found|unknown)\b/i.test(message)) {
    return "جدول یا ستون موردنیاز پیدا نشد. نام‌ها و ساختار منبع داده را بررسی کنید.";
  }
  if (/\b(?:permission denied|forbidden|insufficient permissions|not authorized)\b/i.test(message)) {
    return "مجوز لازم برای انجام این کار را ندارید.";
  }
  if (/\b(?:timed? out|timeout|time limit)\b/i.test(message)) {
    return "زمان انتظار برای پاسخ از حد مجاز گذشت. دوباره تلاش کنید.";
  }
  if (message.startsWith("body/") || /\bmust have required property\b/i.test(message)) {
    return "بعضی اطلاعات فرم ناقص یا نامعتبرند. ورودی‌ها را بررسی کنید.";
  }
  return "در انجام درخواست خطایی رخ داد. ورودی‌ها را بررسی کنید و دوباره تلاش کنید.";
}
