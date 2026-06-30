const { chromium } = require('playwright');

// ========== 配置 ==========
const CONFIG = {
  phone: '9433066921',
  cardCvv: '422',
  firstName: 'James',
  lastName: 'Smith'
};

// 随机邮箱
function randEmail() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let email = '';
  for (let i = 0; i < 16; i++) {
    email += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${email}@gmail.com`;
}

// 随机密码
function randPass() {
  const lower = 'abcdefghijklmnopqrstuvwxyz';
  const upper = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const digits = '0123456789';
  const symbols = '!@#$%^';
  const all = lower + upper + digits + symbols;
  const password = [
    lower[Math.floor(Math.random() * lower.length)],
    upper[Math.floor(Math.random() * upper.length)],
    digits[Math.floor(Math.random() * digits.length)],
    symbols[Math.floor(Math.random() * symbols.length)]
  ];
  for (let i = 4; i < 14; i++) {
    password.push(all[Math.floor(Math.random() * all.length)]);
  }
  return password.sort(() => Math.random() - 0.5).join('');
}

// 从 API 获取随机美国地址
async function getRandomAddress() {
  try {
    const response = await fetch('https://www.meiguodizhi.com/api/v1/dz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '/', method: 'address' })
    });
    const data = await response.json();
    const addr = data.address || data;
    return {
      street: addr.Address || addr.street || '123 Main St',
      city: addr.City || addr.city || 'New York',
      state: addr.State_Full || addr.State || addr.state || 'New York',
      zip: String(addr.Zip_Code || addr.zip || '10001').substring(0, 5),
      cardNumber: addr.Credit_Card_Number || '',
      cardExpiry: addr.Expires || ''
    };
  } catch (error) {
    console.log('[PAY] Address API failed, using fallback');
    return {
      street: '123 Main St',
      city: 'New York',
      state: 'New York',
      zip: '10001',
      cardNumber: '',
      cardExpiry: ''
    };
  }
}

// 填写输入框
async function fillInput(page, selectors, value) {
  for (const selector of selectors) {
    const el = page.locator(selector).first();
    if (await el.count()) {
      await el.fill(value);
      console.log(`[PAY] Filled ${selector}: ${value}`);
      return true;
    }
  }
  console.log(`[PAY] Not found: ${selectors.join('|')}`);
  return false;
}

// Fast 填充 - 模拟密码管理器粘贴节奏（用于 PayPal 表单）
async function fastFill(page, selectors, value) {
  for (const selector of selectors) {
    const el = page.locator(selector).first();
    if (await el.count()) {
      // 1. 先聚焦
      await el.focus();
      await page.waitForTimeout(50);

      // 2. 模拟粘贴（使用 Clipboard API）- 参数包装为对象
      await page.evaluate(({ sel, val }) => {
        const input = document.querySelector(sel);
        if (input) {
          // 触发 focus 事件
          input.dispatchEvent(new Event('focus', { bubbles: true }));

          // 直接设置 value（模拟密码管理器）
          const nativeInputValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
          nativeInputValueSetter.call(input, val);

          // 触发 input 和 change 事件
          input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));

          // 模拟密码管理器插入事件
          input.dispatchEvent(new InputEvent('insertText', {
            bubbles: true,
            cancelable: false,
            inputType: 'insertFromPaste',
            data: val
          }));
        }
      }, { sel: selector, val: value });

      await page.waitForTimeout(30);
      console.log(`[PAY] Fast filled ${selector}: ${value}`);
      return true;
    }
  }
  console.log(`[PAY] Not found: ${selectors.join('|')}`);
  return false;
}

// 选择下拉选项
async function selectOption(page, selectors, value) {
  for (const selector of selectors) {
    const el = page.locator(selector).first();
    if (await el.count()) {
      try {
        await el.selectOption({ label: value });
        console.log(`[PAY] Selected ${selector}: ${value}`);
        return true;
      } catch {
        try {
          await el.selectOption(value);
          return true;
        } catch {}
      }
    }
  }
  return false;
}

// 点击按钮
async function clickButton(page, selectors) {
  for (const selector of selectors) {
    const el = page.locator(selector).first();
    if (await el.count() && await el.isVisible()) {
      await el.click();
      console.log(`[PAY] Clicked: ${selector}`);
      return true;
    }
  }
  // 尝试通过文本查找
  const texts = ['下一页', 'Next', 'Subscribe', 'Pay', 'Continue', 'Agree', '同意并继续'];
  for (const text of texts) {
    const btn = page.locator(`button:has-text("${text}")`).first();
    if (await btn.count() && await btn.isVisible()) {
      await btn.click();
      console.log(`[PAY] Clicked button with text: ${text}`);
      return true;
    }
  }
  return false;
}

// ========== PayPal 协议审批页面 (/agreements/approve) ==========
async function handlePaypalAgreementPage(page) {
  console.log('[PAY] === PayPal Agreement Page ===');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);

  // 查找并点击同意/继续按钮
  const agreeSelectors = [
    'button[data-testid="submit-button"]',
    'button[type="submit"]',
    'button:has-text("同意")',
    'button:has-text("Agree")',
    'button:has-text("继续")',
    'button:has-text("Continue")',
    'button:has-text("确认")',
    'button:has-text("Confirm")',
    '#confirmButton',
    '#agreeButton'
  ];

  // 尝试多种方式点击
  for (const sel of agreeSelectors) {
    const btn = page.locator(sel).first();
    if (await btn.count()) {
      try {
        await btn.scrollIntoViewIfNeeded();
        await page.waitForTimeout(500);
        await btn.click();
        console.log('[PAY] Clicked:', sel);
        await page.waitForLoadState('domcontentloaded');
        await page.waitForTimeout(3000);
        return;
      } catch (e) {
        console.log('[PAY] Click failed:', sel, e.message);
      }
    }
  }

  // 尝试 JS 点击
  console.log('[PAY] Trying JS click...');
  await page.evaluate(() => {
    const buttons = document.querySelectorAll('button');
    for (const btn of buttons) {
      const text = btn.textContent.toLowerCase();
      if (text.includes('agree') || text.includes('同意') || text.includes('continue') || text.includes('继续') || text.includes('confirm') || text.includes('确认')) {
        btn.click();
        console.log('[PAY] JS clicked:', btn.textContent);
        return;
      }
    }
  });
  await page.waitForTimeout(3000);
}
async function handleStripePage(page) {
  console.log('[PAY] === Stripe/OpenAI Page ===');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);

  // 点击 PayPal 按钮
  console.log('[PAY] Looking for PayPal button...');
  const paypalSelectors = [
    '[data-testid="paypal-accordion-item-button"]',
    '.paypal-accordion-item button',
    'button:has-text("PayPal")'
  ];

  for (const sel of paypalSelectors) {
    const btn = page.locator(sel).first();
    if (await btn.count()) {
      try {
        await btn.scrollIntoViewIfNeeded();
        await btn.click({ force: true });
        console.log(`[PAY] Clicked PayPal: ${sel}`);
        break;
      } catch {
        await page.evaluate(() => {
          const b = document.querySelector('[data-testid="paypal-accordion-item-button"]');
          if (b) b.click();
        });
      }
    }
  }

  await page.waitForTimeout(2000);

  // 获取地址
  const address = await getRandomAddress();
  console.log('[PAY] Address:', address);

  // 填写账单地址
  await fillInput(page, ['#billingAddressLine1', '[name="billingAddressLine1"]', '[placeholder*="Address"]'], address.street);

  // 等待地址自动完成
  await page.waitForTimeout(2000);
  const dropdown = page.locator('[role="listbox"], [role="menu"]').first();
  if (await dropdown.count() && await dropdown.isVisible()) {
    const firstOption = dropdown.locator('[role="option"], li').first();
    if (await firstOption.count()) {
      await firstOption.click();
      console.log('[PAY] Selected address autocomplete');
    }
  }

  await fillInput(page, ['#billingLocality', '[name="billingLocality"]', '[placeholder*="City"]'], address.city);
  await fillInput(page, ['#billingPostalCode', '[name="billingPostalCode"]', '[placeholder*="ZIP"]'], address.zip);
  await selectOption(page, ['#billingAdministrativeArea', 'select[name="billingAdministrativeArea"]'], address.state);

  //勾选同意条款
  const checkbox = page.locator('#termsOfServiceConsentCheckbox, [type="checkbox"]').first();
  if (await checkbox.count() && !(await checkbox.isChecked())) {
    await checkbox.check();
    console.log('[PAY] Checked terms');
  }

  // 等待 2 秒后再点击提交
  await page.waitForTimeout(2000);

  // 点击 Subscribe 按钮
  const submitSelectors = [
    'button[data-testid="hosted-payment-submit-button"]',
    'button.SubmitButton-IconContainer',
    'button:has-text("Subscribe")'
  ];
  await clickButton(page, submitSelectors);

  await page.waitForTimeout(3000);
}

// ========== PayPal 登录页处理 (/pay) ==========
async function handlePaypalLoginPage(page) {
  console.log('[PAY] === PayPal Login Page ===');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);

  // 随机延迟
  const randomWait = () => page.waitForTimeout(Math.floor(Math.random() * 1500) + 500);

  // 1. 先点击"创建账户"按钮
  console.log('[PAY] Step 1: Clicking 创建账户...');
  const createAccountBtns = [
    'button:has-text("创建账户")',
    'button:has-text("Create an account")',
    'button:has-text("Create Account")',
    'button:has-text("注册")',
    'a:has-text("创建账户")',
    'a:has-text("Create an account")'
  ];

  let clicked = false;
  for (const sel of createAccountBtns) {
    const btn = page.locator(sel).first();
    if (await btn.count() && await btn.isVisible()) {
      await btn.click();
      console.log(`[PAY] Clicked: ${sel}`);
      clicked = true;
      break;
    }
  }

  if (!clicked) {
    console.log('[PAY] 创建账户 button not found, trying alternative...');
    // 尝试查找包含 account/account 相关文本的链接或按钮
    await page.evaluate(() => {
      const elements = document.querySelectorAll('button, a, span');
      for (const el of elements) {
        const text = el.textContent.toLowerCase();
        if (text.includes('create') && text.includes('account')) {
          el.click();
          console.log('[PAY] JS clicked:', el.textContent);
          return;
        }
      }
    });
  }

  await page.waitForLoadState('domcontentloaded');
  await randomWait();

  // 2. 等待邮箱输入框出现，填写邮箱触发校验
  console.log('[PAY] Step 2: Fill email to trigger validation...');
  const email = randEmail();
  console.log('[PAY] Email:', email);

  const emailSelectors = [
    'input#email',
    'input[type="email"]',
    'input[name="email"]',
    'input[name="login_email"]',
    'input[placeholder*="邮箱"]',
    'input[aria-label*="email"]'
  ];

  await fillInput(page, emailSelectors, email);
  await randomWait();

  // 3. 点击继续/下一步（触发邮箱校验）
  console.log('[PAY] Step 3: Click Next to validate email...');
  const nextSelectors = [
    'button[type="submit"]',
    'button[data-testid="submit-button"]',
    'button:has-text("下一页")',
    'button:has-text("Next")',
    'button:has-text("继续")',
    'button:has-text("Continue")'
  ];

  for (const sel of nextSelectors) {
    const btn = page.locator(sel).first();
    if (await btn.count() && await btn.isVisible()) {
      try {
        await btn.click({ force: true });
        console.log(`[PAY] Clicked: ${sel}`);
        break;
      } catch (e) {
        await page.evaluate((selector) => {
          const el = document.querySelector(selector);
          if (el) el.click();
        }, sel);
      }
    }
  }

  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(3000);

  // 4. 检查是否跳转到访客支付页面
  const newUrl = page.url();
  console.log('[PAY] New URL:', newUrl);
}

// ========== PayPal 简单访客支付（仅填邮箱+继续） ==========
async function handlePaypalGuestCheckoutSimple(page) {
  console.log('[PAY] === PayPal Guest Checkout (Simple) ===');
  await page.waitForLoadState('domcontentloaded');
  await page.waitForTimeout(2000);

  // 检查邮箱是否已填写
  const emailInput = page.locator('input[type="email"], input[name="login_email"]').first();
  if (await emailInput.count()) {
    const currentValue = await emailInput.inputValue();
    if (currentValue && currentValue.includes('@')) {
      console.log('[PAY] Email already filled:', currentValue);
      // 邮箱已填，直接点击继续
      await page.waitForTimeout(1000);
      const nextSelectors = [
        'button[type="submit"]',
        'button[data-testid="submit-button"]',
        'button:has-text("下一页")',
        'button:has-text("Next")',
        'button:has-text("继续")',
        'button:has-text("Continue")',
        'button:has-text("同意并继续")'
      ];
      await clickButton(page, nextSelectors);
      await page.waitForTimeout(3000);
      return;
    }
  }

  // 邮箱未填，填写新邮箱
  const email = randEmail();
  console.log('[PAY] Email:', email);

  const emailSelectors = [
    'input#email',
    'input[type="email"]',
    'input[name="email"]',
    'input[placeholder*="邮箱"]',
    'input[aria-label*="email"]',
    'input[name="login_email"]'
  ];
  await fillInput(page, emailSelectors, email);

  await page.waitForTimeout(1000);

  // 点击继续/下一页
  const nextSelectors = [
    'button[type="submit"]',
    'button[data-testid="submit-button"]',
    'button:has-text("下一页")',
    'button:has-text("Next")',
    'button:has-text("继续")',
    'button:has-text("Continue")'
  ];
  await clickButton(page, nextSelectors);

  await page.waitForTimeout(3000);
}

// ========== Capsolver 验证码识别 ==========
async function solveRecaptcha(page, siteKey, pageUrl) {
  const CAPSOLVER_API_KEY = process.env.CAPSOLVER_API_KEY || '';

  if (!CAPSOLVER_API_KEY) {
    console.log('[PAY] CAPSOLVER_API_KEY not set, skipping captcha');
    return null;
  }

  console.log('[PAY] Solving reCAPTCHA with Capsolver...');

  // 创建任务
  const createTask = await fetch('https://api.capsolver.com/createTask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      clientKey: CAPSOLVER_API_KEY,
      task: {
        type: 'ReCaptchaV2TaskProxyLess',
        websiteURL: pageUrl,
        websiteKey: siteKey
      }
    })
  });

  const createResult = await createTask.json();
  if (createResult.errorId) {
    console.log('[PAY] Capsolver create task failed:', createResult.errorDescription);
    return null;
  }

  const taskId = createResult.taskId;
  console.log('[PAY] Capsolver taskId:', taskId);

  // 等待结果（最多等待 60 秒）
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(2000);

    const getResult = await fetch('https://api.capsolver.com/getTaskResult', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        clientKey: CAPSOLVER_API_KEY,
        taskId: taskId
      })
    });

    const result = await getResult.json();
    if (result.status === 'ready') {
      console.log('[PAY] Capsolver solved captcha successfully');
      return result.solution.gRecaptchaResponse;
    }

    console.log(`[PAY] Waiting captcha solution... (${i + 1}/30)`);
  }

  console.log('[PAY] Capsolver timeout');
  return null;
}

// ========== PayPal Checkout 页面处理 (/checkoutweb) ==========
async function handlePaypalCheckoutPage(page, filledOnce = false) {
  console.log('[PAY] === PayPal Checkout Page ===');

  // 如果已经填充过一次，跳过
  if (filledOnce) {
    console.log('[PAY] Already filled once, skipping...');
    await page.waitForTimeout(3000);
    return { filled: true };
  }

  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForTimeout(3000);

  const url = page.url();

  // 检测是否有 reCAPTCHA
  const captchaFrame = page.frameLocator('iframe[name="recaptcha"]').first();
  const hasCaptcha = await captchaFrame.locator('body').count() > 0;

  if (hasCaptcha) {
    console.log('[PAY] reCAPTCHA detected, trying to solve...');

    // 获取 siteKey
    const siteKey = await page.evaluate(() => {
      const iframe = document.querySelector('iframe[name="recaptcha"]');
      if (iframe) {
        const src = iframe.src;
        const match = src.match(/siteKey=([^&]+)/);
        return match ? match[1] : null;
      }
      return null;
    });

    console.log('[PAY] reCAPTCHA siteKey:', siteKey);

    if (siteKey) {
      const captchaToken = await solveRecaptcha(page, siteKey, url);

      if (captchaToken) {
        // 注入 captcha token
        await page.evaluate((token) => {
          // 找到 captcha callback 并注入
          const callbacks = Object.keys(window).filter(k => k.startsWith('__recaptcha__'));
          for (const cb of callbacks) {
            try {
              window[cb].callback(token);
              console.log('[PAY] Injected captcha token via:', cb);
            } catch {}
          }

          // 尝试直接设置 g-recaptcha-response
          const textarea = document.querySelector('#g-recaptcha-response');
          if (textarea) {
            textarea.value = token;
            textarea.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }, captchaToken);

        console.log('[PAY] Captcha token injected');
        await page.waitForTimeout(2000);
      }
    }
  }

  // US checkout 流程
  // 切换国家为 US
  const countrySelect = page.locator('#country').first();
  if (await countrySelect.count()) {
    const currentCountry = await countrySelect.inputValue();
    if (currentCountry !== 'US') {
      await countrySelect.selectOption('US');
      console.log('[PAY] Switched country to US');
      await page.waitForTimeout(3000);
    }
  }

  const address = await getRandomAddress();
  const email = randEmail();
  const password = randPass();

  console.log('[PAY] Email:', email);
  console.log('[PAY] Password:', password);
  console.log('[PAY] Address:', address);

  // 一次性填充所有字段（Fast 填充 - 模拟密码管理器）
  console.log('[PAY] Fast filling all fields (password manager style)...');
  await fastFill(page, ['#email', 'input[type="email"]'], email);
  await fastFill(page, ['#phone', 'input[type="tel"]'], CONFIG.phone);
  if (address.cardNumber) {
    await fastFill(page, ['#cardNumber', 'input[name="cardNumber"]'], address.cardNumber);
  }
  if (address.cardExpiry) {
    await fastFill(page, ['#cardExpiry', 'input[name="cardExpiry"]'], address.cardExpiry);
  }
  await fastFill(page, ['#cardCvv', 'input[name="cardCvv"]'], CONFIG.cardCvv);
  await fastFill(page, ['#password', 'input[type="password"]'], password);
  await fastFill(page, ['#firstName', 'input[name="firstName"]'], CONFIG.firstName);
  await fastFill(page, ['#lastName', 'input[name="lastName"]'], CONFIG.lastName);
  await fastFill(page, ['#billingLine1', 'input[name="billingLine1"]'], address.street);
  await fastFill(page, ['#billingCity', 'input[name="billingCity"]'], address.city);
  await fastFill(page, ['#billingPostalCode', 'input[name="billingPostalCode"]'], address.zip);
  await selectOption(page, ['#billingState', 'select[name="billingState"]'], address.state);

  // 填充完等待5秒后提交
  console.log('[PAY] All fields filled, waiting 5 seconds before submit...');
  await page.waitForTimeout(5000);

  // 点击提交按钮
  const submitSelectors = [
    'button[data-testid="submit-button"]',
    'button[data-testid="hosted-payment-submit-button"]',
    'button:has-text("Agree")',
    'button:has-text("Agree & Create Account")'
  ];

  let clicked = false;
  for (const sel of submitSelectors) {
    const btn = page.locator(sel).first();
    if (await btn.count()) {
      try {
        await btn.click({ force: true, timeout: 5000 });
        console.log(`[PAY] Clicked: ${sel}`);
        clicked = true;
        break;
      } catch (e) {
        // 尝试 JS 点击
        try {
          await page.evaluate((selector) => {
            const el = document.querySelector(selector);
            if (el) el.click();
          }, sel);
          console.log(`[PAY] JS clicked: ${sel}`);
          clicked = true;
          break;
        } catch {}
      }
    }
  }

  if (!clicked) {
    console.log('[PAY] Submit button not found or blocked');
  }

  await page.waitForTimeout(3000);
  return { filled: true };
}

// ========== PayPal 中国访客支付页面 ==========
async function handlePaypalGuestCheckout(page) {
  console.log('[PAY] === PayPal Guest Checkout (CN) ===');

  // 随机等待函数
  const randomWait = () => page.waitForTimeout(Math.floor(Math.random() * 2000) + 500);

  const address = await getRandomAddress();
  const email = randEmail();
  const password = randPass();

  console.log('[PAY] Email:', email);
  console.log('[PAY] Password:', password);
  console.log('[PAY] Card:', address.cardNumber, address.cardExpiry);

  await randomWait();

  // 填写邮箱
  await fillInput(page, [
    'input[placeholder*="邮箱"]',
    '#email',
    '[name="email"]'
  ], email);
  await randomWait();

  // 填写电话（中国 +86）
  await fillInput(page, [
    'input[placeholder*="电话"]',
    '#phone',
    '[name="phone"]'
  ], CONFIG.phone);
  await randomWait();

  // 填写卡信息
  if (address.cardNumber) {
    await fillInput(page, [
      'input[placeholder*="卡号"]',
      '#cardNumber',
      '[name="cardNumber"]'
    ], address.cardNumber);
    await randomWait();
  }

  if (address.cardExpiry) {
    await fillInput(page, [
      'input[placeholder*="有效期"]',
      '#cardExpiry',
      '[name="cardExpiry"]'
    ], address.cardExpiry);
    await randomWait();
  }

  await fillInput(page, [
    'input[placeholder*="CSC"]',
    'input[placeholder*="CVV"]',
    '#cardCvv'
  ], CONFIG.cardCvv);
  await randomWait();

  // 填写姓名
  await fillInput(page, ['input[placeholder*="名"]', '#firstName'], CONFIG.firstName);
  await randomWait();
  await fillInput(page, ['input[placeholder*="姓"]', '#lastName'], CONFIG.lastName);
  await randomWait();

  // 填写地址
  await selectOption(page, ['select[name="province"]', '#province'], '广东');
  await randomWait();
  await fillInput(page, ['input[placeholder*="市"]', '#city'], '深圳');
  await randomWait();
  await fillInput(page, ['input[placeholder*="地址"]', '#addressLine1'], address.street);
  await randomWait();
  await fillInput(page, ['input[placeholder*="邮编"]', '#postalCode'], address.zip);
  await randomWait();

  // 填写密码
  await fillInput(page, [
    'input[placeholder*="密码"]',
    '#password',
    '[name="password"]'
  ], password);
  await randomWait();

  // 填写出生日期（格式：YYYY-MM-DD）
  await fillInput(page, [
    'input[placeholder*="出生"]',
    '#dob',
    '[name="birthDate"]'
  ], '1990-01-15');
  await randomWait();

  // 填写身份证号（随机）
  await fillInput(page, [
    'input[placeholder*="身份证"]',
    '#idNumber',
    '[name="idNumber"]'
  ], '440305199001150012');
  await randomWait();

  // 点击同意并继续
  await clickButton(page, [
    'button:has-text("同意并继续")',
    'button:has-text("Agree")',
    'button[data-testid="submit-button"]'
  ]);
}

// ========== 主函数 ==========
async function main() {
  const args = process.argv.slice(2);
  let url = '';
  let headed = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--url') {
      url = args[i + 1] || '';
      i++;
    }
    if (args[i] === '--headed') {
      headed = true;
    }
  }

  if (!url) {
    console.error('[PAY] Missing --url parameter');
    process.exit(1);
  }

  console.log('[PAY] Starting payment automation...');
  console.log('[PAY] URL:', url);
  console.log('[PAY] Headed:', headed);

  const browser = await chromium.launch({
    headless: !headed,
    channel: process.platform === 'win32' ? 'chrome' : undefined,
    args: [
      '--disable-blink-features=AutomationControlled',
      '--disable-features=IsolateOrigins,site-per-process',
      '--no-sandbox',
      '--disable-web-security',
      '--disable-infobars',
      '--disable-dev-shm-usage',
      '--disable-browser-side-navigation',
      '--window-size=1280,720'
    ]
  });
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 720 },
    locale: 'en-US',
    timezoneId: 'America/New_York',
    geolocation: { latitude: 40.7128, longitude: -74.0060 }, // New York
    permissions: ['geolocation']
  });
  const page = await context.newPage();

  // 核心 stealth 配置（精简版，避免触发检测）
  await page.addInitScript(() => {
    // 1. 移除 webdriver 标记（最关键）
    Object.defineProperty(navigator, 'webdriver', { get: () => undefined });

    // 2. 伪装 Chrome 对象
    window.chrome = { runtime: {}, app: {} };

    // 3. 伪装 userAgentData（与 UA 对齐）
    Object.defineProperty(navigator, 'userAgentData', {
      get: () => ({
        brands: [
          { brand: 'Google Chrome', version: '120' },
          { brand: 'Chromium', version: '120' },
          { brand: 'Not-A.Brand', version: '24' }
        ],
        mobile: false,
        platform: 'Windows'
      })
    });

    // 4. 伪装插件
    Object.defineProperty(navigator, 'plugins', {
      get: () => {
        const arr = [
          { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
          { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' }
        ];
        arr.length = 2;
        return arr;
      }
    });

    // 5. 伪装语言
    Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] });

    // 6. 伪装 platform
    Object.defineProperty(navigator, 'platform', { get: () => 'Win32' });

    // 7. 隐藏自动化属性
    const proto = navigator.__proto__;
    delete proto.webdriver;
    navigator.__proto__ = proto;

    // 8. 清除自动化标记
    delete window.document.$cdc_asdjflasutopfhvcZLmcfl_;
    delete window.document.$cdc_;
  });
  console.log('[PAY] Core stealth mode enabled');

  console.log('[PAY] Navigating to payment page...');
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });

  // 循环处理页面跳转
  let maxLoops = 10;
  let checkoutFilledOnce = false;  // 标记 checkoutweb 是否已填充

  for (let i = 0; i < maxLoops; i++) {
    const fullUrl = page.url();
    const urlParts = fullUrl.split('/');
    const host = urlParts[2] || '';
    const path = urlParts.slice(3).join('/');

    console.log(`[PAY] Loop ${i}: host=${host}, path=${path.substring(0, 50)}...`);
    console.log(`[PAY] Full URL: ${fullUrl.substring(0, 100)}...`);

    // 检查各个匹配条件
    console.log(`[PAY] Check: pay.openai=${host.includes('pay.openai.com')}, stripe=${host.includes('checkout.stripe.com')}`);
    console.log(`[PAY] Check: paypal/pay=${host.includes('paypal.com') && (path.startsWith('pay') || path.includes('/pay'))}`);
    console.log(`[PAY] Check: paypal/agreements=${host.includes('paypal.com') && path.includes('agreements/approve')}`);
    console.log(`[PAY] Check: paypal/checkoutweb=${host.includes('paypal.com') && path.includes('checkoutweb')}`);

    await page.waitForTimeout(2000);

    if (host.includes('pay.openai.com') || host.includes('checkout.stripe.com')) {
      await handleStripePage(page);
      continue;
    }

    if (host.includes('paypal.com') && (path.startsWith('pay') || path.includes('/pay'))) {
      await handlePaypalLoginPage(page);
      continue;
    }

    // PayPal 协议审批页面
    if (host.includes('paypal.com') && path.includes('agreements/approve')) {
      await handlePaypalAgreementPage(page);
      continue;
    }

    if (host.includes('paypal.com') && path.includes('checkoutweb')) {
      const result = await handlePaypalCheckoutPage(page, checkoutFilledOnce);
      if (result && result.filled) {
        checkoutFilledOnce = true;
      }
      continue;
    }

    // 检查是否完成（URL包含 success/complete）
    if (path.includes('success') || path.includes('complete') || path.includes('confirmation')) {
      console.log('[PAY] === Payment Completed ===');
      console.log('[PAY] Final URL:', page.url());
      break;
    }

    // 无匹配页面，等待变化
    console.log('[PAY] Page not matched, waiting...');
    await page.waitForTimeout(5000);
  }

  console.log('[PAY] Automation finished');

  if (!headed) {
    await browser.close();
  }
}

main().catch(err => {
  console.error('[PAY] Error:', err.message);
  process.exit(1);
});