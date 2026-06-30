/**
 * 从 API 获取随机美国地址和银行卡信息
 * API: https://www.meiguodizhi.com/api/v1/dz
 */
async function getRandomAddress() {
    try {
        const response = await fetch('https://www.meiguodizhi.com/api/v1/dz', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: '/', method: 'address' })
        });
        const data = await response.json();
        const addr = data.address || data;

        // 处理过期时间格式：API返回 "11/2027"，需要转换成 "11/27"
        let expiry = addr.Expires || '';
        if (expiry && expiry.length > 5) {
            // 格式 MM/YYYY -> MM/YY
            const parts = expiry.split('/');
            if (parts.length === 2 && parts[1].length === 4) {
                expiry = `${parts[0]}/${parts[1].substring(2, 4)}`;
            }
        }

        return {
            street: addr.Address || addr.street || '123 Main St',
            city: addr.City || addr.city || 'New York',
            state: addr.State_Full || addr.State || addr.state || 'New York',
            zip: String(addr.Zip_Code || addr.zip || '10001').substring(0, 5),
            cardNumber: addr.Credit_Card_Number || '',
            cardExpiry: expiry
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

module.exports = { getRandomAddress };