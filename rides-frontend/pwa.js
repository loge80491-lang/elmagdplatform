(() => {
  const button = document.getElementById("installApp");
  let promptEvent = null;
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js", {scope:"./"})
      .then(reg => reg.update()).catch(err => console.error("PWA registration failed", err)));
  }
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault(); promptEvent = event; if (button) button.hidden = false;
  });
  window.addEventListener("appinstalled", () => { promptEvent=null; if(button) button.hidden=true; });
  if (button) button.addEventListener("click", async () => {
    if (promptEvent) {
      promptEvent.prompt(); await promptEvent.userChoice; promptEvent=null; button.hidden=true; return;
    }
    if (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone) {
      button.hidden=true; return;
    }
    if (/iphone|ipad|ipod/i.test(navigator.userAgent)) {
      alert("لتثبيت رحلات المجد على iPhone: افتح الصفحة في Safari، واضغط مشاركة، ثم «إضافة إلى الشاشة الرئيسية».");
    } else {
      alert("افتح التطبيق في Chrome، ثم قائمة ⋮ واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».");
    }
  });
})();