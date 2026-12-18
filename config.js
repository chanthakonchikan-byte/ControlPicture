// แก้ค่าตรงนี้ก่อน deploy (ค่าทั้งหมดเปิดเผยฝั่งเบราว์เซอร์ได้ ห้ามใส่ service_role key)
window.APP_CONFIG = {
  // URL ของ Apps Script Web App (ลงท้ายด้วย /exec)
  GAS_URL: "https://script.google.com/macros/s/AKfycbyEU8skVWD0HESIjpo6nMYbzF0a4bvN4r9sqbAchcQwiwSlqLLxzp2JQndtam_nZDuy/exec",

  // Supabase: Project URL และ anon/publishable key (ไม่บังคับ ถ้าเว้นว่างจะไม่แสดงตัวนับ/ชื่องานจากฐานข้อมูล)
  SUPABASE_URL: "https://klxfvqmxuswburiuzmxs.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_oqPzdGXdoYoTFVy_o89JGQ_dp09nmO0",

  // งานเริ่มต้น เปลี่ยนงานได้ด้วยลิงก์ ?e=ชื่อสั้นภาษาอังกฤษ เช่น https://your-app.vercel.app/?e=newyear2027
  DEFAULT_EVENT: "main",
  EVENT_NAME: "ภาพบรรยากาศงาน"
};
