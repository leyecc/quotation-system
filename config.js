// 預設值設定檔。第一次開啟（或按「還原設定為預設值」）時會使用這裡的內容。
// 之後在網頁「設定」裡修改的內容只會存在該瀏覽器，不會改到這個檔案。
// 注意：如果 GitHub 儲存庫是公開的，這裡的資料任何人都看得到。
window.QUOTE_DEFAULTS = {
  seller: {
    name: '樂燁文創有限公司',
    taxId: '94176662',
    address: '台北市大同區昌吉街106號1樓',
    contact: '郭恕瑋',
    phone: '0912-917-830',
    email: 'rex.leyecc@gmail.com'
  },
  taxRate: 5,          // 營業稅率 (%)
  numberPrefix: '',    // 報價單編號前綴，例如 'Q' 會產生 Q20261130-01
  dateStyle: 'ad',     // 'ad' 西元 / 'roc' 民國
  defaultNotes: ''     // 預設備註，例如：報價有效期限 30 日；付款方式：月結 30 天
};
