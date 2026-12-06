(function () {
  "use strict";
  if (window.__xyloraListenLoaded) return;
  window.__xyloraListenLoaded = true;

  const VOL_KEY = "xylora-listen-volume";
  const ICON = {
    play: '<svg viewBox="0 0 24 24"><path d="M7.05 3.6A1 1 0 0 0 5.5 4.43v15.14a1 1 0 0 0 1.55.83l11.38-7.57a1 1 0 0 0 0-1.66z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><rect x="5.5" y="3.5" width="4.5" height="17" rx="1.2"/><rect x="14" y="3.5" width="4.5" height="17" rx="1.2"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M4.6 4.2A.9.9 0 0 0 3.2 5v14a.9.9 0 0 0 1.4.8L15 12.8V19a1 1 0 0 0 2 0V5a1 1 0 0 0-2 0v6.2z"/><rect x="18.3" y="4" width="2.5" height="16" rx="1.2"/></svg>',
    prev: '<svg viewBox="0 0 24 24"><path d="M19.4 4.2A.9.9 0 0 1 20.8 5v14a.9.9 0 0 1-1.4.8L9 12.8V19a1 1 0 0 1-2 0V5a1 1 0 0 1 2 0v6.2z"/><rect x="3.2" y="4" width="2.5" height="16" rx="1.2"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>',
    search: '<svg viewBox="0 0 24 24"><path d="M10.5 3a7.5 7.5 0 0 1 5.96 12.05l4.25 4.24-1.42 1.42-4.24-4.25A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>',
    vol: '<svg viewBox="0 0 24 24"><path d="M3 9.5v5h4l5 4.5v-14L7 9.5zM15.5 8.2a5 5 0 0 1 0 7.6l-1.3-1.5a3 3 0 0 0 0-4.6zm2.6-3a9 9 0 0 1 0 13.6l-1.3-1.5a7 7 0 0 0 0-10.6z"/></svg>',
    mute: '<svg viewBox="0 0 24 24"><path d="M3 9.5v5h4l5 4.5v-14L7 9.5zm13.3-.9 2.2 2.2 2.2-2.2 1.4 1.4-2.2 2.2 2.2 2.2-1.4 1.4-2.2-2.2-2.2 2.2-1.4-1.4 2.2-2.2-2.2-2.2z"/></svg>',
    users: '<svg viewBox="0 0 24 24"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm7.5 0a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM2 20c0-3.3 3.1-6 7-6s7 2.7 7 6v1H2zm15.2-5.9c2.8.3 4.8 2.4 4.8 5V21h-4v-1c0-2.3-.3-4.2-.8-5.9z"/></svg>',
    queue: '<svg viewBox="0 0 24 24"><path d="M3 5h14v2H3zm0 6h14v2H3zm0 6h9v2H3zm15-3.5V9h2v4.1A3 3 0 1 1 18 16a3 3 0 0 1 0-.3z"/></svg>',
    crown: '<svg viewBox="0 0 24 24"><path d="M3 7l5 4 4-6 4 6 5-4-2 11H5z"/></svg>',
    leave: '<svg viewBox="0 0 24 24"><path d="M10 3h9a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-9v-2h9V5h-9zm-.6 4.6L11 9l-2 2h8v2H9l2 2-1.6 1.4L5 12z"/></svg>',
    music: '<svg viewBox="0 0 24 24"><path d="M9 18.5A3.5 3.5 0 1 1 7 15.3V5l12-2.5v12.9A3.5 3.5 0 1 1 17 12.2V6.2L9 7.9z"/></svg>',
  };

  const CSS = `
:host{all:initial}
[hidden]{display:none!important}
*{box-sizing:border-box;margin:0;padding:0;font-family:"Circular Std","Montserrat",system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
button{font:inherit;color:inherit;background:none;border:0;cursor:pointer}
svg{width:100%;height:100%;fill:currentColor;display:block}
.panel{position:fixed;top:14px;right:14px;bottom:14px;width:min(410px,calc(100vw - 28px));z-index:2147482500;display:flex;flex-direction:column;border-radius:22px;overflow:hidden;color:#fff;
  background:rgba(14,14,16,.78);backdrop-filter:blur(26px) saturate(150%);-webkit-backdrop-filter:blur(26px) saturate(150%);
  border:1px solid rgba(255,255,255,.09);box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 0 1px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.06);
  transform:translateX(calc(100% + 40px)) scale(.96);opacity:0;pointer-events:none;
  transition:transform .55s cubic-bezier(.2,.95,.25,1.05),opacity .35s ease}
.panel.open{transform:none;opacity:1;pointer-events:auto}
.panel.dj{border-color:rgba(117,255,190,.52);box-shadow:0 30px 80px rgba(0,0,0,.6),0 0 42px rgba(30,215,96,.2)}
.tint{position:absolute;inset:0;z-index:-1;pointer-events:none;background:linear-gradient(180deg,var(--c1,#1db954) 0%,transparent 62%);opacity:.5;transition:background 1.2s ease}
.tint::after{content:"";position:absolute;inset:0;background:radial-gradient(120% 60% at 85% 0%,var(--c2,#0f6d34) 0%,transparent 60%);opacity:.7;transition:background 1.2s ease}
.head{display:flex;align-items:center;gap:10px;padding:16px 16px 6px}
.logo{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:#1ed760;color:#000;padding:8px;box-shadow:0 6px 18px rgba(30,215,96,.35)}
.htxt{flex:1;min-width:0}
.htxt b{display:block;font-size:15px;letter-spacing:-.01em}
.htxt span{display:flex;align-items:center;gap:6px;font-size:12px;color:rgba(255,255,255,.65)}
.live{width:7px;height:7px;border-radius:50%;background:#1ed760;box-shadow:0 0 0 0 rgba(30,215,96,.6);animation:pulse 1.8s infinite}
.live.off{background:#777;animation:none}
@keyframes pulse{70%{box-shadow:0 0 0 7px rgba(30,215,96,0)}100%{box-shadow:0 0 0 0 rgba(30,215,96,0)}}
.iconbtn{width:34px;height:34px;border-radius:50%;padding:8px;color:rgba(255,255,255,.75);transition:background .2s,color .2s,transform .2s}
.iconbtn:hover{background:rgba(255,255,255,.1);color:#fff}
.iconbtn:active{transform:scale(.9)}
.hero{padding:10px 18px 4px;display:flex;flex-direction:column;align-items:center}
.cover{position:relative;width:min(220px,46vh);aspect-ratio:1;border-radius:12px;overflow:hidden;background:linear-gradient(135deg,#2a2a2a,#151515);
  box-shadow:0 22px 50px rgba(0,0,0,.55);transition:transform .6s cubic-bezier(.2,.9,.2,1.2),box-shadow .6s}
.cover.playing{animation:breathe 4.5s ease-in-out infinite}
@keyframes breathe{50%{transform:scale(1.025);box-shadow:0 28px 60px rgba(0,0,0,.6),0 0 40px var(--glow,rgba(30,215,96,.25))}}
.cover img{width:100%;height:100%;object-fit:cover;display:block;animation:imgIn .6s ease both}
@keyframes imgIn{from{opacity:0;transform:scale(1.08);filter:blur(8px)}}
.cover .ph{position:absolute;inset:0;display:grid;place-items:center;color:rgba(255,255,255,.25);padding:30%}
.cover .loading{position:absolute;inset:0;display:grid;place-items:center;background:rgba(0,0,0,.45);backdrop-filter:blur(3px);opacity:0;transition:opacity .3s}
.cover .loading.on{opacity:1}
.spin{width:34px;height:34px;border-radius:50%;border:3px solid rgba(255,255,255,.2);border-top-color:#1ed760;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.meta{width:100%;display:flex;align-items:center;gap:10px;margin-top:16px}
.mt{flex:1;min-width:0}
.title{font-size:19px;font-weight:800;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.artist{font-size:13.5px;color:rgba(255,255,255,.66);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.by{font-size:11px;color:rgba(255,255,255,.45);margin-top:3px}
.lyric{grid-column:1/-1;width:100%;min-height:20px;margin-top:8px;text-align:center;font-size:13px;line-height:1.5;color:#b7f4cf;transition:opacity .2s}
.mini .mt .mini-lyric{display:block;color:#b7f4cf;font-size:11px;margin-top:2px;max-width:280px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.eq{display:flex;align-items:flex-end;gap:2.5px;width:20px;height:16px;flex:none}
.eq{opacity:.35;transition:opacity .3s}.eq.on{opacity:1}
.eq i{flex:1;background:#1ed760;border-radius:1px;height:20%;transition:height .3s}
.eq.on i{animation:eq 1s ease-in-out infinite}
.eq.on i:nth-child(2){animation-delay:-.4s;animation-duration:.8s}
.eq.on i:nth-child(3){animation-delay:-.2s;animation-duration:1.15s}
.eq.on i:nth-child(4){animation-delay:-.7s;animation-duration:.9s}
@keyframes eq{0%,100%{height:20%}50%{height:100%}}
.prog{width:100%;margin-top:14px}
.bar{position:relative;height:14px;display:flex;align-items:center;cursor:pointer}
.bar .track{position:absolute;left:0;right:0;height:4px;border-radius:4px;background:rgba(255,255,255,.2);overflow:hidden}
.bar .fill{height:100%;width:0;background:#fff;border-radius:4px}
.bar:hover .fill{background:#1ed760}
.bar .knob{position:absolute;width:12px;height:12px;border-radius:50%;background:#fff;left:0;transform:translateX(-50%) scale(0);transition:transform .15s;box-shadow:0 2px 6px rgba(0,0,0,.5)}
.bar:hover .knob{transform:translateX(-50%) scale(1)}
.times{display:flex;justify-content:space-between;font-size:11px;color:rgba(255,255,255,.55);margin-top:2px;font-variant-numeric:tabular-nums}
.ctrls{display:flex;align-items:center;justify-content:center;gap:22px;margin-top:6px}
.ctrls .sm{width:40px;height:40px;padding:10px;border-radius:50%;color:rgba(255,255,255,.8);transition:color .2s,transform .15s,background .2s}
.ctrls .sm:hover{color:#fff;background:rgba(255,255,255,.08)}
.ctrls .sm:active{transform:scale(.88)}
.big{width:56px;height:56px;border-radius:50%;background:#fff;color:#000;padding:17px;box-shadow:0 8px 24px rgba(0,0,0,.35);transition:transform .2s cubic-bezier(.3,1.6,.5,1),background .2s}
.big:hover{transform:scale(1.07);background:#1ed760}
.big:active{transform:scale(.93)}
.big:disabled,.sm:disabled{opacity:.35;pointer-events:none}
.volrow{display:flex;align-items:center;gap:10px;width:100%;margin-top:8px;padding:0 4px}
.volrow .vi{width:30px;height:30px;padding:6px;color:rgba(255,255,255,.7);border-radius:50%}
.volrow .vi:hover{color:#fff;background:rgba(255,255,255,.08)}
.volrow small{font-size:10.5px;color:rgba(255,255,255,.4);white-space:nowrap}
input[type=range]{-webkit-appearance:none;appearance:none;flex:1;height:4px;border-radius:4px;outline:0;cursor:pointer;
  background:linear-gradient(90deg,#fff var(--v,60%),rgba(255,255,255,.2) var(--v,60%))}
input[type=range]:hover{background:linear-gradient(90deg,#1ed760 var(--v,60%),rgba(255,255,255,.2) var(--v,60%))}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:12px;height:12px;border-radius:50%;background:#fff;box-shadow:0 2px 6px rgba(0,0,0,.5)}
input[type=range]::-moz-range-thumb{width:12px;height:12px;border:0;border-radius:50%;background:#fff}
.tabs{position:relative;display:flex;gap:4px;margin:12px 14px 0;padding:4px;border-radius:999px;background:rgba(0,0,0,.35)}
.tabs button{position:relative;z-index:1;flex:1;height:32px;border-radius:999px;font-size:12.5px;font-weight:700;color:rgba(255,255,255,.65);display:flex;align-items:center;justify-content:center;gap:6px;transition:color .25s}
.tabs button svg{width:15px;height:15px}
.tabs button.on{color:#000}
.tabs .ind{position:absolute;top:4px;bottom:4px;left:4px;border-radius:999px;background:#fff;transition:transform .4s cubic-bezier(.2,.9,.2,1.15),width .4s;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.badge{min-width:17px;height:17px;padding:0 5px;border-radius:9px;background:#1ed760;color:#000;font-size:10px;display:inline-grid;place-items:center}
.tabs button.on .badge{background:#000;color:#fff}
.body{flex:1;min-height:0;overflow:auto;padding:12px 10px 12px;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.2) transparent}
.body::-webkit-scrollbar{width:8px}.body::-webkit-scrollbar-thumb{background:rgba(255,255,255,.18);border-radius:8px}
.view{display:none;animation:viewIn .35s cubic-bezier(.2,.9,.2,1) both}
.view.on{display:block}
@keyframes viewIn{from{opacity:0;transform:translateY(10px)}}
.search{height:46px;border-radius:999px;background:rgba(255,255,255,.1);display:flex;align-items:center;padding:0 14px;gap:10px;border:2px solid transparent;transition:background .2s,border-color .2s,box-shadow .2s;margin:0 4px 10px}
.search:hover{background:rgba(255,255,255,.14)}
.search:focus-within{border-color:#fff;background:rgba(255,255,255,.16);box-shadow:0 0 0 4px rgba(255,255,255,.06)}
.search .si{width:20px;height:20px;color:rgba(255,255,255,.7);flex:none}
.search input{flex:1;min-width:0;height:100%;background:none;border:0;outline:0;color:#fff;font-size:14.5px}
.search input::placeholder{color:rgba(255,255,255,.55)}
.search .clr{width:24px;height:24px;padding:4px;color:rgba(255,255,255,.6);display:none}
.search.has .clr{display:block}
.sec{display:flex;align-items:center;justify-content:space-between;padding:10px 8px 6px;font-size:11.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.55)}
.row{display:flex;align-items:center;gap:11px;padding:7px 8px;border-radius:10px;transition:background .18s;animation:fadeUp .35s cubic-bezier(.2,.9,.2,1) both;animation-delay:calc(var(--i,0) * 28ms);cursor:default}
.row:hover{background:rgba(255,255,255,.08)}
.arow{position:relative;display:flex;align-items:center;gap:14px;margin:2px 4px 6px;padding:14px;border-radius:14px;background:linear-gradient(135deg,rgba(255,255,255,.1),rgba(255,255,255,.04));cursor:pointer;transition:background .2s,transform .2s;animation:fadeUp .4s cubic-bezier(.2,.9,.2,1) both}
.arow:hover{background:linear-gradient(135deg,rgba(255,255,255,.16),rgba(255,255,255,.07))}
.arow img{width:64px;height:64px;border-radius:50%;object-fit:cover;flex:none;box-shadow:0 6px 18px rgba(0,0,0,.5);background:#282828}
.arow .tx{flex:1;min-width:0}
.arow .tx b{display:block;font-size:19px;font-weight:800;letter-spacing:-.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.arow .tx span{font-size:12.5px;color:rgba(255,255,255,.6)}
.arow .aplay{width:44px;height:44px;border-radius:50%;background:#1ed760;color:#000;padding:13px;flex:none;opacity:0;transform:translateY(6px);transition:opacity .2s,transform .2s;box-shadow:0 6px 16px rgba(0,0,0,.4)}
.arow:hover .aplay{opacity:1;transform:none}
.arow .aplay:hover{transform:scale(1.07)}
@keyframes fadeUp{from{opacity:0;transform:translateY(8px)}}
.row .th{position:relative;width:44px;height:44px;border-radius:6px;overflow:hidden;flex:none;background:#282828}
.row .th img{width:100%;height:100%;object-fit:cover}
.row .th .hov{position:absolute;inset:0;display:grid;place-items:center;background:rgba(0,0,0,.55);opacity:0;transition:opacity .15s;padding:13px;color:#fff}
.row:hover .th .hov{opacity:1}
.row .tx{flex:1;min-width:0}
.row .tx b{display:block;font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.row .tx span{display:block;font-size:12px;color:rgba(255,255,255,.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
.row.cur .tx b{color:#1ed760}
.row.past{opacity:.45}
.row .d{font-size:12px;color:rgba(255,255,255,.5);font-variant-numeric:tabular-nums}
.act{display:flex;gap:4px;opacity:0;transform:translateX(6px);transition:opacity .18s,transform .18s}
.row:hover .act,.row:focus-within .act{opacity:1;transform:none}
.act button{width:30px;height:30px;border-radius:50%;padding:7px;color:rgba(255,255,255,.8);background:rgba(255,255,255,.08);transition:background .15s,color .15s,transform .15s}
.act button:hover{background:#1ed760;color:#000;transform:scale(1.08)}
.act button.rm:hover{background:#e22134;color:#fff}
.av{width:40px;height:40px;border-radius:7px;flex:none;position:relative;background:#2a2a2a center/cover no-repeat;image-rendering:pixelated;box-shadow:0 2px 8px rgba(0,0,0,.45),inset 0 0 0 1px rgba(255,255,255,.08)}
.av:not(.mc){background-image:linear-gradient(110deg,#2a2a2a 30%,#3a3a3a 50%,#2a2a2a 70%);background-size:200% 100%;animation:avs 1.2s linear infinite}
@keyframes avs{to{background-position:-200% 0}}
.av.mc{animation:avin .3s ease both}
@keyframes avin{from{opacity:.4;transform:scale(.85)}}
.av .dot{position:absolute;right:-3px;bottom:-3px;width:11px;height:11px;border-radius:50%;background:#1ed760;border:2px solid #181818}
.av .dot.off{background:#666}
.you{font-style:normal;font-weight:500;color:rgba(255,255,255,.45)}
.crown{display:inline-block;width:13px;height:13px;color:#ffc940;vertical-align:-1px;margin-left:5px}
.pill{height:30px;padding:0 14px;border-radius:999px;font-size:12.5px;font-weight:700;background:#fff;color:#000;transition:transform .15s,background .2s;white-space:nowrap}
.pill:hover{transform:scale(1.05);background:#1ed760}
.pill.ghost{background:rgba(255,255,255,.1);color:#fff}
.pill.ghost:hover{background:rgba(255,255,255,.2)}
.pill.sent{background:rgba(30,215,96,.18);color:#1ed760;pointer-events:none}
.inv{margin:2px 4px 10px;padding:12px;border-radius:14px;background:linear-gradient(135deg,rgba(30,215,96,.22),rgba(30,215,96,.06));border:1px solid rgba(30,215,96,.35);display:flex;align-items:center;gap:11px;animation:popIn .45s cubic-bezier(.2,1.3,.4,1) both}
@keyframes popIn{from{opacity:0;transform:scale(.9)}}
.inv .tx{flex:1;min-width:0;font-size:13px}
.inv .tx b{font-weight:800}
.inv .tx span{display:block;font-size:11.5px;color:rgba(255,255,255,.6);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.empty{padding:26px 16px;text-align:center;color:rgba(255,255,255,.55);font-size:13px;line-height:1.5}
.empty .ei{width:44px;height:44px;margin:0 auto 10px;color:rgba(255,255,255,.25)}
.filter{margin:0 4px 6px;height:36px;border-radius:10px;background:rgba(255,255,255,.07);border:1px solid rgba(255,255,255,.06);color:#fff;padding:0 12px;width:calc(100% - 8px);outline:0;font-size:13px}
.filter:focus{border-color:rgba(255,255,255,.35)}
.foot{padding:10px 14px 14px;display:none}
.foot.on{display:block}
.leave{width:100%;height:44px;border-radius:999px;background:#e22134;color:#fff;font-weight:800;font-size:14px;display:flex;align-items:center;justify-content:center;gap:8px;box-shadow:0 8px 22px rgba(226,33,52,.35);transition:transform .2s,background .2s,box-shadow .2s}
.leave svg{width:18px;height:18px}
.leave:hover{background:#f0283c;transform:translateY(-1px);box-shadow:0 12px 28px rgba(226,33,52,.45)}
.leave:active{transform:scale(.97)}
.mini{position:fixed;top:14px;right:14px;z-index:2147482400;display:flex;align-items:center;gap:9px;padding:6px 14px 6px 6px;border-radius:999px;max-width:270px;
  background:rgba(14,14,16,.78);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);border:1px solid rgba(255,255,255,.1);color:#fff;box-shadow:0 10px 30px rgba(0,0,0,.45);
  transform:translateY(-140%);opacity:0;transition:transform .5s cubic-bezier(.2,1.2,.3,1),opacity .3s;cursor:pointer}
.mini.on{transform:none;opacity:1}
.mini img{width:32px;height:32px;border-radius:50%;object-fit:cover;background:#333;animation:rot 9s linear infinite;animation-play-state:paused}
.mini.playing img{animation-play-state:running}
@keyframes rot{to{transform:rotate(360deg)}}
.mini .mt{min-width:0}
.mini b{display:block;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini span{display:block;font-size:11px;color:rgba(255,255,255,.6);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.toasts{position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147482600;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none}
.toast{pointer-events:auto;padding:10px 16px;border-radius:999px;background:rgba(20,20,22,.92);border:1px solid rgba(255,255,255,.1);color:#fff;font-size:13px;font-weight:600;box-shadow:0 10px 30px rgba(0,0,0,.45);backdrop-filter:blur(14px);animation:toastIn .45s cubic-bezier(.2,1.3,.4,1) both;max-width:min(440px,90vw)}
.toast.out{animation:toastOut .35s ease both}
@keyframes toastIn{from{opacity:0;transform:translateY(-16px) scale(.92)}}
@keyframes toastOut{to{opacity:0;transform:translateY(-12px) scale(.95)}}
.toast.big{border-radius:16px;padding:12px;display:flex;align-items:center;gap:12px;background:linear-gradient(135deg,rgba(18,40,26,.96),rgba(16,16,18,.96));border-color:rgba(30,215,96,.4)}
.toast.big img,.toast.big .ph{width:46px;height:46px;border-radius:8px;object-fit:cover;background:#1ed760;color:#000;padding:0;flex:none}
.toast.big .ph{padding:12px}
.toast.big .tx{min-width:0;font-weight:500}
.toast.big .tx b{font-weight:800}
.toast.big .tx span{display:block;font-size:11.5px;color:rgba(255,255,255,.6);margin-top:3px}
.toast.big kbd{font-family:inherit;padding:1px 6px;border-radius:5px;background:rgba(255,255,255,.14);color:#1ed760;font-weight:800}
.unlock{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);padding:10px 18px;border-radius:999px;background:#1ed760;color:#000;font-weight:800;font-size:13px;box-shadow:0 10px 26px rgba(30,215,96,.4);display:none;animation:popIn .4s both}
.unlock.on{display:block}
@media (max-height:900px){
  .hero{display:grid;grid-template-columns:88px minmax(0,1fr);column-gap:14px;align-items:center;padding:8px 18px 0}
  .cover{width:88px;border-radius:10px;grid-column:1;grid-row:1}
  .cover .ph{padding:26%}.spin{width:24px;height:24px}
  .meta{margin-top:0;grid-column:2;grid-row:1}
  .title{font-size:17px}
  .prog,.ctrls,.volrow{grid-column:1 / -1}
  .prog{margin-top:10px}
  .ctrls{margin-top:0}
  .big{width:48px;height:48px;padding:14px}
  .volrow{margin-top:2px}
  .tabs{margin-top:8px}
}
@media (prefers-reduced-motion:reduce){*{animation-duration:.01s!important;transition-duration:.01s!important}}
`;

  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (s) => {
    s = Math.max(0, Math.floor(Number(s) || 0));
    return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  };
  const hue = (name) => {
    let h = 0;
    for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return h;
  };
  // Minecraft face (base + hat layer) cropped from the player's server skin, like the tab list
  const heads = new Map();
  function headUrl(name) {
    const key = String(name);
    if (heads.has(key)) return heads.get(key);
    const job = new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = c.height = 64;
          const g = c.getContext("2d");
          g.imageSmoothingEnabled = false;
          g.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
          g.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
          resolve(c.toDataURL());
        } catch { resolve(""); }
      };
      img.onerror = () => resolve("");
      img.src = "/mcskin-of/" + encodeURIComponent(key);
    });
    job.then((url) => { heads.set(key, url); if (!url) setTimeout(() => heads.delete(key), 60000); });
    heads.set(key, job);
    return job;
  }
  function fillHeads(scope) {
    scope.querySelectorAll(".av[data-head]:not([data-done])").forEach((el) => {
      el.dataset.done = "1";
      const got = heads.get(el.dataset.head);
      const put = (url) => { if (url) { el.style.backgroundImage = `url(${url})`; el.classList.add("mc"); } };
      if (typeof got === "string") put(got);
      else headUrl(el.dataset.head).then(put);
    });
  }
  const avatar = (name, online) => {
    const got = heads.get(String(name));
    const ready = typeof got === "string" && got;
    return `<div class="av${ready ? " mc" : ""}" data-head="${esc(name)}"${ready ? ` data-done="1" style="background-image:url(${got})"` : ""}>${online === undefined ? "" : `<i class="dot${online ? "" : " off"}"></i>`}</div>`;
  };

  // ---------- DOM ----------
  const host = document.createElement("div");
  host.id = "xylora-listen";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>${CSS}</style>
<div class="toasts"></div>
<div class="mini" title="Open the listening party"><img alt=""><div class="mt"><b></b><span></span><span class="mini-lyric"></span></div><div class="eq"><i></i><i></i><i></i><i></i></div></div>
<section class="panel" role="dialog" aria-label="Listening party">
  <div class="tint"></div>
  <header class="head">
    <div class="logo">${ICON.music}</div>
    <div class="htxt"><b>Listening Party</b><span><i class="live off"></i><em class="hsub" style="font-style:normal">Not in a party</em></span></div>
    <button class="iconbtn x" title="Close (Esc)">${ICON.close}</button>
  </header>
  <div class="hero">
    <div class="cover"><div class="ph">${ICON.music}</div><div class="loading"><div class="spin"></div></div></div>
    <div class="meta"><div class="mt"><div class="title">Nothing playing</div><div class="artist">Search for a song to start the party</div><div class="by"></div></div><div class="eq"><i></i><i></i><i></i><i></i></div></div>
    <div class="prog"><div class="bar"><div class="track"><div class="fill"></div></div><div class="knob"></div></div><div class="times"><span class="t0">0:00</span><span class="t1">0:00</span></div></div>
    <div class="ctrls">
      <button class="sm prev" title="Previous">${ICON.prev}</button>
      <button class="big pp" title="Play / pause for everyone">${ICON.play}</button>
      <button class="sm nxt" title="Skip for everyone">${ICON.next}</button>
    </div>
    <div class="volrow"><button class="vi" title="Mute">${ICON.vol}</button><input class="vol" type="range" min="0" max="100" step="1"><small>only you</small></div>
    <div class="lyric" aria-label="Current lyric"></div>
  </div>
  <nav class="tabs"><div class="ind"></div>
    <button data-tab="party">${ICON.users}<span>Party</span><span class="badge pbadge" hidden></span></button>
    <button data-tab="queue">${ICON.queue}<span>Queue</span></button>
    <button data-tab="search">${ICON.search}<span>Search</span></button>
  </nav>
  <div class="body">
    <div class="view" data-view="party"></div>
    <div class="view" data-view="queue"></div>
    <div class="view" data-view="search">
      <label class="search"><span class="si">${ICON.search}</span><input class="q" placeholder="What do you want to play?" autocomplete="off" spellcheck="false"><button class="clr" title="Clear">${ICON.close}</button></label>
      <div class="results"></div>
    </div>
  </div>
  <div class="foot"><button class="leave">${ICON.leave}Leave party</button></div>
  <button class="unlock">Click to turn on the music</button>
</section>`;

  const $ = (sel) => root.querySelector(sel);
  const panel = $(".panel");
  const views = {
    party: $('[data-view="party"]'),
    queue: $('[data-view="queue"]'),
    search: $('[data-view="search"]'),
  };
  const ui = {
    tint: $(".tint"), hsub: $(".hsub"), heading: $(".htxt b"), live: $(".live"), cover: $(".cover"), loading: $(".cover .loading"),
    title: $(".hero .title"), artist: $(".hero .artist"), by: $(".hero .by"), eq: $(".hero .eq"),
    bar: $(".bar"), fill: $(".bar .fill"), knob: $(".bar .knob"), t0: $(".t0"), t1: $(".t1"),
    pp: $(".pp"), prev: $(".prev"), nxt: $(".nxt"), vol: $(".vol"), vi: $(".vi"),
    tabs: $(".tabs"), ind: $(".tabs .ind"), pbadge: $(".pbadge"), foot: $(".foot"), leave: $(".leave"),
    q: $(".q"), search: $(".search"), results: $(".results"), toasts: $(".toasts"), mini: $(".mini"), unlock: $(".unlock"),
    lyric: $(".lyric"), miniLyric: $(".mini-lyric"),
  };

  function mount() {
    const parent = document.fullscreenElement && document.fullscreenElement.tagName !== "CANVAS" ? document.fullscreenElement : document.body;
    if (parent && host.parentNode !== parent) parent.appendChild(host);
  }
  if (document.body) mount(); else document.addEventListener("DOMContentLoaded", mount);
  document.addEventListener("fullscreenchange", mount);
  window.__xyloraKeyShields = window.__xyloraKeyShields || [];
  window.__xyloraKeyShields.push(host);
  // The game canvas never takes focus, so a focused search box would keep eating keys after you click back into the game
  function releaseKeys() {
    const active = root.activeElement;
    if (active && active.blur) active.blur();
  }
  host.__xyloraShouldShield = () => isOpen && !document.pointerLockElement && !!root.activeElement;
  window.addEventListener("mousedown", (e) => {
    if (!e.composedPath().includes(host)) releaseKeys();
  }, true);
  window.addEventListener("touchstart", (e) => {
    if (!e.composedPath().includes(host)) releaseKeys();
  }, true);
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement) releaseKeys();
  });
  ["mousedown", "mouseup", "click", "wheel", "contextmenu"].forEach((type) => {
    host.addEventListener(type, (e) => e.stopPropagation());
  });

  // ---------- state ----------
  let state = null;
  let djMode = false;
  let clockOffset = 0;
  let stateAt = 0;
  let isOpen = false;
  let tab = "search";
  let sentInvites = new Map();
  let lastSearch = "";
  let searchSeq = 0;
  let filterText = "";
  let fillFor = "";
  let shownInvites = new Set();

  const audio = new Audio();
  audio.preload = "auto";
  let loadedUid = "";
  let candIndex = 0;
  let audioReady = false;
  let needsUnlock = false;
  let lastAudioTime = 0;
  let lastAudioAdvance = 0;
  let recoveryCount = 0;
  let recoveryAt = 0;
  let failedUid = "";
  let displayTime = 0;
  let resumePosition = null;
  let restorePosition = null;
  let rebuffering = false;
  let lastBufferEnd = 0;
  let lastBufferAdvance = 0;
  let lastSyncSeek = 0;
  let volume = Math.min(1, Math.max(0, Number(localStorage.getItem(VOL_KEY) ?? 0.6)));
  if (!Number.isFinite(volume)) volume = 0.6;
  let muted = false;

  function send(op, extra) {
    const socket = window.__xyloraGameSocket;
    if (!socket || socket.readyState !== 1) {
      toast("Join the server to use the listening party");
      return;
    }
    socket.send(JSON.stringify(Object.assign({ type: "xylora-listen", op },
      djMode && (op === "play" || op === "queue") ? { global: true } : {}, extra || {})));
  }

  const party = () => state && state.party;
  const current = () => {
    const p = party();
    return p && p.index >= 0 && p.index < p.queue.length ? p.queue[p.index] : null;
  };
  const serverNow = () => Date.now() + clockOffset;
  function expectedPos() {
    const p = party();
    if (!p || !current()) return 0;
    return p.paused ? p.pos : p.pos + (serverNow() - stateAt) / 1000;
  }

  // ---------- toasts ----------
  function toast(text, opts) {
    const el = document.createElement("div");
    el.className = "toast" + (opts && opts.big ? " big" : "");
    if (opts && opts.html) el.innerHTML = opts.html; else el.textContent = text;
    ui.toasts.appendChild(el);
    const life = (opts && opts.life) || 3200;
    setTimeout(() => {
      el.classList.add("out");
      setTimeout(() => el.remove(), 380);
    }, life);
    while (ui.toasts.children.length > 4) ui.toasts.firstChild.remove();
    return el;
  }

  function inviteToast(inv) {
    const t = inv.track;
    const el = toast("", {
      big: true,
      life: 12000,
      html: `${t && t.cover ? `<img src="${esc(t.cover)}" alt="">` : `<div class="ph">${ICON.music}</div>`}
        <div class="tx"><b>${esc(inv.from)}</b> invited you to a listening party
        <span>${t ? esc(t.title + " · " + t.artist) : "Nothing playing yet"} — type <kbd>/listen</kbd> to join</span></div>
        <button class="pill">Join</button>`,
    });
    el.querySelector(".pill").onclick = () => {
      send("accept", { partyId: inv.partyId });
      el.remove();
    };
  }

  // ---------- open / close ----------
  function open() {
    mount();
    if (document.fullscreenElement && document.fullscreenElement.tagName === "CANVAS" && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
    }
    if (document.exitPointerLock) document.exitPointerLock();
    isOpen = true;
    panel.classList.add("open");
    if (!party() && (state && state.invites && state.invites.length)) setTab("party");
    render();
    tryPlay();
  }
  function close() {
    isOpen = false;
    panel.classList.remove("open");
    releaseKeys();
    renderMini();
  }
  $(".x").onclick = close;
  ui.mini.onclick = () => (isOpen ? close() : open());
  // g26-auth.js stops key/input events at the window so the game never sees them, then hands them here
  host.__xyloraKeyHandler = (e) => {
    const target = e.composedPath()[0];
    if (e.type === "keydown" && e.key === "Escape") { e.preventDefault(); close(); return; }
    if (target === ui.vol) {
      if (e.type === "input") setVolumeFromSlider();
    } else if (target === ui.q) {
      if (e.type === "input") onSearchInput();
      else if (e.type === "keydown" && e.key === "Enter") { clearTimeout(searchTimer); runSearch(ui.q.value.trim()); }
    } else if (target && target.classList && target.classList.contains("filter") && e.type === "input") {
      filterText = target.value;
      renderParty();
    }
  };
  window.xyloraListen = { open, close, audio };

  // ---------- tabs ----------
  function setTab(name) {
    tab = name;
    ui.tabs.querySelectorAll("button").forEach((b, i) => {
      const on = b.dataset.tab === name;
      b.classList.toggle("on", on);
      if (on) {
        ui.ind.style.width = b.offsetWidth + "px";
        ui.ind.style.transform = `translateX(${b.offsetLeft - 4}px)`;
      }
    });
    Object.entries(views).forEach(([k, v]) => v.classList.toggle("on", k === name));
    $(".body").scrollTop = 0;
    renderTab();
    if (name === "search") {
      if (!ui.results.childElementCount) runSearch("");
      if (isOpen) setTimeout(() => ui.q.focus(), 60);
    }
  }
  ui.tabs.querySelectorAll("button").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));

  // ---------- controls ----------
  ui.pp.onclick = () => {
    const p = party();
    if (!current()) { setTab("search"); return; }
    send(p.paused ? "resume" : "pause");
    needsUnlock = false;
    tryPlay();
  };
  ui.nxt.onclick = () => send("skip");
  ui.prev.onclick = () => send("prev");
  ui.leave.onclick = () => {
    send("leave");
    stopAudio();
  };
  ui.bar.onclick = (e) => {
    const t = current();
    if (!t) return;
    const r = ui.bar.getBoundingClientRect();
    const dur = trackDuration();
    if (!dur) return;
    send("seek", { t: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur });
  };
  function applyVolume() {
    audio.volume = muted ? 0 : volume * volume;
    ui.vol.value = Math.round(volume * 100);
    ui.vol.style.setProperty("--v", (muted ? 0 : volume * 100) + "%");
    ui.vi.innerHTML = muted || volume === 0 ? ICON.mute : ICON.vol;
  }
  function setVolumeFromSlider() {
    volume = Math.min(1, Math.max(0, ui.vol.value / 100));
    muted = false;
    localStorage.setItem(VOL_KEY, String(volume));
    applyVolume();
  }
  ui.vol.addEventListener("input", setVolumeFromSlider);
  ui.vol.addEventListener("change", setVolumeFromSlider);
  ui.vi.onclick = () => { muted = !muted; applyVolume(); };
  applyVolume();
  ui.unlock.onclick = () => { needsUnlock = false; ui.unlock.classList.remove("on"); tryPlay(true); };
  window.addEventListener("pointerdown", (event) => {
    if (event.isTrusted && needsUnlock && party()?.global) tryPlay(true);
  }, true);

  // ---------- search ----------
  const dz = (path) => fetch("/api/mapi?u=" + encodeURIComponent("https://api.deezer.com/" + path)).then((r) => r.json());
  const mapTrack = (d) => d && d.title && d.artist ? {
    id: d.id, title: d.title || d.title_short, artist: d.artist.name, artistId: d.artist.id,
    album: d.album ? d.album.title : "", cover: d.album ? d.album.cover_medium : "", coverXl: d.album ? d.album.cover_xl : "", dur: d.duration,
    rank: d.rank || 0,
  } : null;

  // ---------- Spotify-style relevance ----------
  const norm = (x) => String(x || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/&/g, " and ").replace(/['’`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const baseTitle = (x) => norm(String(x || "").replace(/\s*[([].*?[)\]]\s*/g, " ").replace(/\s+-\s+.*$/, ""));
  const VARIANT = /\b(karaoke|tribute|instrumental|cover|covers|remix|sped up|slowed|reverb|nightcore|8d|lullaby|originally performed|made famous|in the style of|piano version|acapella|a cappella|live)\b/i;
  const wordHit = (tok, word) => {
    if (word === tok || (tok.length >= 3 && word.startsWith(tok))) return true;
    if (tok.length < 5 || Math.abs(tok.length - word.length) > 1) return false;
    let i = 0, j = 0, edits = 0;
    while (i < tok.length && j < word.length) {
      if (tok[i] === word[j]) { i++; j++; continue; }
      if (++edits > 1) return false;
      if (tok.length >= word.length) i++;
      if (word.length >= tok.length) j++;
    }
    return edits + (tok.length - i) + (word.length - j) <= 1;
  };
  const JUNK_ARTIST = /karaoke|tribute|ringtone|sound ?alike|cover band|covers|lullaby|we love|parody|piano (?:tribute|players)|string quartet|quintet|ensemble|orchestra|8-bit|music box|kids|baby/i;
  const JUNK_TITLE = /ringtone|marimba|parody|原曲|in the style of|made famous|originally performed|karaoke|tribute|instrumental|music box|lullaby|8-bit/i;
  function rankTracks(q, list) {
    const nq = norm(q), toks = nq.split(" ").filter(Boolean);
    const wantVariant = VARIANT.test(q) || JUNK_TITLE.test(q);
    const maxRank = Math.max(1, ...list.map((t) => t.rank || 0));
    const scored = list.map((t, i) => {
      const title = norm(t.title), artist = norm(t.artist), bt = baseTitle(t.title);
      const tw = title.split(" "), aw = artist.split(" ");
      const inT = toks.filter((k) => tw.some((w) => wordHit(k, w))).length;
      const inA = toks.filter((k) => aw.some((w) => wordHit(k, w))).length;
      const hit = toks.filter((k) => tw.some((w) => wordHit(k, w)) || aw.some((w) => wordHit(k, w))).length;
      if (toks.length && hit < Math.max(1, Math.ceil(toks.length * 0.75))) return null;
      // popularity matters most among results that match the words, like Spotify
      let score = (toks.length ? hit / toks.length : 1) * 100 + Math.sqrt((t.rank || 0) / maxRank) * 90 - i * 0.4;
      if (bt === nq || title === nq) score += 22;
      else if (bt.startsWith(nq) || nq.startsWith(bt + " ")) score += 10;
      if (artist === nq) score += 30;
      if (nq === bt + " " + artist || nq === artist + " " + bt) score += 40;
      if (inT && inA && inT + inA > toks.length) score -= 25; // artist named after the song = cover act
      if (!wantVariant && (JUNK_ARTIST.test(t.artist) || JUNK_TITLE.test(t.title) || JUNK_TITLE.test(t.album))) score -= 90;
      else if (!wantVariant && (VARIANT.test(t.title) || VARIANT.test(t.album))) score -= 35;
      return { t, score };
    }).filter(Boolean).sort((a, b) => b.score - a.score);
    const seen = new Set();
    return scored.map((x) => x.t).filter((t) => {
      const k = baseTitle(t.title) + "|" + norm(t.artist);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  // Show an artist as the top result only if it really is the best answer (not a cover act named after a song)
  function pickArtist(q, artists, tracks) {
    const nq = norm(q);
    const a = (artists || []).filter((x) => x && x.name && norm(x.name) === nq).sort((x, y) => (y.nb_fan || 0) - (x.nb_fan || 0))[0];
    if (!a || JUNK_ARTIST.test(a.name)) return null;
    const fans = a.nb_fan || 0;
    const songNamed = tracks.find((t) => baseTitle(t.title) === nq && norm(t.artist) !== nq);
    if (songNamed && (songNamed.rank || 0) > 300000 && fans < 500000) return null;
    return fans >= 5000 || !songNamed ? a : null;
  }

  let searchTimer = 0;
  function onSearchInput() {
    ui.search.classList.toggle("has", !!ui.q.value);
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => runSearch(ui.q.value.trim()), 280);
  }
  $(".clr").onclick = (e) => {
    e.preventDefault();
    ui.q.value = "";
    ui.search.classList.remove("has");
    runSearch("");
    ui.q.focus();
  };

  let searchTracks = [];
  let searchArtist = null;
  const rowHtml = (t, i) => `
        <div class="row" style="--i:${Math.min(i, 16)}" data-i="${i}">
          <div class="th">${t.cover ? `<img loading="lazy" src="${esc(t.cover)}" alt="">` : ""}<button class="hov" data-a="play" title="Play now for everyone">${ICON.play}</button></div>
          <div class="tx"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.album && t.album !== t.title ? " · " + esc(t.album) : ""}</span></div>
          <div class="act"><button data-a="queue" title="Add to queue">${ICON.plus}</button></div>
          <div class="d">${fmt(t.dur)}</div>
        </div>`;
  async function runSearch(q) {
    if (q === lastSearch && ui.results.childElementCount) return;
    lastSearch = q;
    const seq = ++searchSeq;
    ui.results.innerHTML = `<div class="empty"><div class="spin" style="margin:0 auto"></div></div>`;
    try {
      if (!q) {
        const data = await dz("chart/0/tracks?limit=30");
        if (seq !== searchSeq) return;
        searchArtist = null;
        searchTracks = (data.data || data.tracks?.data || []).map(mapTrack).filter(Boolean);
        ui.results.innerHTML = `<div class="sec">Top hits right now</div>` + searchTracks.map(rowHtml).join("");
        return;
      }
      const enc = encodeURIComponent(q);
      const [songs, artists] = await Promise.allSettled([dz("search?q=" + enc + "&limit=60"), dz("search/artist?q=" + enc + "&limit=8")]);
      if (seq !== searchSeq) return;
      if (songs.status !== "fulfilled") throw new Error("search");
      let tracks = rankTracks(q, (songs.value.data || []).map(mapTrack).filter(Boolean));
      const artist = artists.status === "fulfilled" ? pickArtist(q, artists.value.data, tracks) : null;
      let popular = [];
      if (artist) {
        try {
          const top = await dz("artist/" + artist.id + "/top?limit=10");
          if (seq !== searchSeq) return;
          popular = (top.data || []).map(mapTrack).filter(Boolean).slice(0, 5);
        } catch {}
        const keys = new Set(popular.map((t) => baseTitle(t.title) + "|" + norm(t.artist)));
        tracks = tracks.filter((t) => !keys.has(baseTitle(t.title) + "|" + norm(t.artist)));
      }
      searchArtist = artist && popular.length ? { name: artist.name, pic: artist.picture_medium || "", fans: artist.nb_fan || 0, first: popular[0] } : null;
      searchTracks = popular.concat(tracks).slice(0, 40);
      if (!searchTracks.length) {
        ui.results.innerHTML = `<div class="empty"><div class="ei">${ICON.search}</div>No songs found for “${esc(q)}”</div>`;
        return;
      }
      let html = "";
      if (searchArtist) {
        html += `<div class="sec">Top result</div>
          <div class="arow" data-artist="1"><img src="${esc(searchArtist.pic)}" alt=""><div class="tx"><b>${esc(searchArtist.name)}</b><span>Artist${searchArtist.fans ? " · " + Number(searchArtist.fans).toLocaleString() + " fans" : ""}</span></div><button class="aplay" title="Play ${esc(searchArtist.name)}">${ICON.play}</button></div>
          <div class="sec">Popular</div>` + popular.map(rowHtml).join("");
        if (tracks.length) html += `<div class="sec">Songs</div>` + tracks.slice(0, 40 - popular.length).map((t, i) => rowHtml(t, i + popular.length)).join("");
      } else {
        html = `<div class="sec">Songs</div>` + searchTracks.map(rowHtml).join("");
      }
      ui.results.innerHTML = html;
    } catch {
      if (seq === searchSeq) ui.results.innerHTML = `<div class="empty">Search is not working right now. Try again in a moment.</div>`;
    }
  }
  ui.results.addEventListener("click", (e) => {
    if (e.target.closest("[data-artist]") && searchArtist) {
      send("play", { track: searchArtist.first });
      needsUnlock = false;
      tryPlay(true);
      return;
    }
    const btn = e.target.closest("[data-a]");
    const row = e.target.closest(".row");
    if (!row) return;
    const t = searchTracks[Number(row.dataset.i)];
    if (!t) return;
    const action = btn ? btn.dataset.a : "play";
    send(action, { track: t });
    needsUnlock = false;
    if (action === "play") {
      row.animate([{ background: "rgba(30,215,96,.35)" }, { background: "transparent" }], { duration: 700 });
    } else {
      btn.animate([{ transform: "scale(1.4) rotate(90deg)" }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(.2,1.4,.4,1)" });
    }
  });
  ui.results.addEventListener("dblclick", (e) => e.preventDefault());

  // ---------- render ----------
  let coverUid = "";
  function setColors(img) {
    try {
      const c = document.createElement("canvas");
      c.width = c.height = 16;
      const ctx = c.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, 16, 16);
      const d = ctx.getImageData(0, 0, 16, 16).data;
      let best = null;
      let bestScore = -1;
      let avg = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        avg[0] += r; avg[1] += g; avg[2] += b;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const score = (max - min) * (max > 40 && max < 245 ? 1 : 0.2);
        if (score > bestScore) { bestScore = score; best = [r, g, b]; }
      }
      avg = avg.map((v) => Math.round(v / 256));
      const a = best || avg;
      panel.style.setProperty("--c1", `rgb(${a[0]},${a[1]},${a[2]})`);
      panel.style.setProperty("--c2", `rgb(${avg[0]},${avg[1]},${avg[2]})`);
      panel.style.setProperty("--glow", `rgba(${a[0]},${a[1]},${a[2]},.45)`);
    } catch {}
  }

  function renderHero() {
    const p = party();
    const t = current();
    const global = !!p?.global;
    const canControl = !global || djMode;
    panel.classList.toggle("dj", djMode || global);
    ui.heading.textContent = djMode ? "Server DJ" : global ? "Server-wide music" : "Listening Party";
    ui.live.classList.toggle("off", !p);
    ui.hsub.textContent = djMode
      ? global ? "Playing for everyone · /listen all stop to end" : "Choose a song to play for everyone"
      : global ? "Your music will resume when the DJ stops"
      : p
      ? `${p.members.filter((m) => m.online).length} listening · hosted by ${p.host}`
      : "Not in a party";
    ui.foot.classList.toggle("on", !!p && !global && !djMode);
    const n = (state && state.invites ? state.invites.length : 0);
    ui.pbadge.hidden = !n;
    ui.pbadge.textContent = n;

    if (!t) {
      if (coverUid !== "") {
        coverUid = "";
        ui.cover.querySelectorAll("img").forEach((i) => i.remove());
        panel.style.removeProperty("--c1");
        panel.style.removeProperty("--c2");
      }
      ui.title.textContent = p && p.queue.length ? "Queue finished" : "Nothing playing";
      ui.artist.textContent = p && p.queue.length ? "Finding more songs like the last one…" : "Search for a song to start the party";
      ui.by.textContent = "";
      ui.loading.classList.toggle("on", !!(p && p.queue.length));
    } else {
      if (coverUid !== t.uid) {
        coverUid = t.uid;
        ui.cover.querySelectorAll("img").forEach((i) => i.remove());
        if (t.coverXl || t.cover) {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.alt = "";
          img.onload = () => setColors(img);
          img.src = t.coverXl || t.cover;
          ui.cover.insertBefore(img, ui.loading);
        }
      }
      ui.title.textContent = t.title;
      ui.artist.textContent = t.artist;
      ui.by.textContent = t.by ? `Added by ${t.by}` : "";
      ui.loading.classList.toggle("on", !t.cands || ((!audioReady || audio.readyState < 3 || rebuffering) && !p.paused));
    }
    const playing = !!(t && p && !p.paused);
    ui.pp.innerHTML = playing ? ICON.pause : ICON.play;
    ui.pp.title = playing ? "Pause for everyone" : "Play for everyone";
    const audible = playing && audioReady && !audio.paused && audio.readyState >= 3;
    ui.cover.classList.toggle("playing", audible);
    ui.eq.classList.toggle("on", audible);
    ui.pp.disabled = !canControl;
    ui.nxt.disabled = !t || !canControl;
    ui.prev.disabled = !(p && p.queue.length) || !canControl;
    ui.bar.style.pointerEvents = canControl ? "" : "none";
    ui.q.disabled = !canControl;
    ui.unlock.classList.toggle("on", needsUnlock && playing);
  }

  function renderParty() {
    const v = views.party;
    const p = party();
    const me = state ? state.me : "";
    const invs = (state && state.invites) || [];
    const members = p ? p.members : [];
    const inParty = new Set(members.map((m) => m.name.toLowerCase()));
    const online = ((state && state.online) || []).filter((n) => n.toLowerCase() !== String(me).toLowerCase() && !inParty.has(n.toLowerCase()));
    const filtered = online.filter((n) => n.toLowerCase().includes(filterText.toLowerCase()));
    const iAmHost = p && p.host.toLowerCase() === String(me).toLowerCase();
    let html = "";
    if (invs.length) {
      html += `<div class="sec">Invites</div>` + invs.map((inv) => `
        <div class="inv">${avatar(inv.from)}
          <div class="tx"><b>${esc(inv.from)}</b> invited you
            <span>${inv.track ? "♫ " + esc(inv.track.title + " · " + inv.track.artist) : "Party of " + inv.size}</span></div>
          <button class="pill" data-accept="${esc(inv.partyId)}">Join</button>
          <button class="pill ghost" data-decline="${esc(inv.partyId)}">✕</button>
        </div>`).join("");
    }
    if (p) {
      html += `<div class="sec">In this party · ${members.length}</div>` + members.map((m, i) => `
        <div class="row" style="--i:${i}">${avatar(m.name, m.online)}
          <div class="tx"><b>${esc(m.name)}${m.host ? `<i class="crown" title="Host">${ICON.crown}</i>` : ""}${m.name.toLowerCase() === String(me).toLowerCase() ? ' <em class="you">(you)</em>' : ""}</b>
          <span>${m.online ? (m.host ? "Host" : "Listening") : "Reconnecting…"}</span></div>
          ${iAmHost && !m.host ? `<div class="act"><button class="rm" data-kick="${esc(m.name)}" title="Remove from party">${ICON.close}</button></div>` : ""}
        </div>`).join("");
    }
    html += `<div class="sec">Invite players · ${online.length} online</div>`;
    html += `<input class="filter" placeholder="Find a player…" value="${esc(filterText)}" spellcheck="false">`;
    if (!online.length) {
      html += `<div class="empty"><div class="ei">${ICON.users}</div>No one else is online right now.</div>`;
    } else if (!filtered.length) {
      html += `<div class="empty">No players match “${esc(filterText)}”</div>`;
    } else {
      html += filtered.slice(0, 80).map((n, i) => {
        const sent = sentInvites.has(n.toLowerCase()) && Date.now() - sentInvites.get(n.toLowerCase()) < 120000;
        return `<div class="row" style="--i:${Math.min(i, 16)}">${avatar(n, true)}<div class="tx"><b>${esc(n)}</b><span>Online</span></div>
          <button class="pill${sent ? " sent" : ""}" data-invite="${esc(n)}">${sent ? "Invited ✓" : "Invite"}</button></div>`;
      }).join("");
    }
    if (!p && !invs.length) {
      html = `<div class="empty" style="padding-top:12px"><div class="ei">${ICON.music}</div>Start a party by playing a song or inviting a friend.<br>Everyone in the party hears the same music.</div>` + html;
    }
    const hadFocus = root.activeElement && root.activeElement.classList.contains("filter");
    const caret = hadFocus ? root.activeElement.selectionStart : 0;
    v.innerHTML = html;
    const f = v.querySelector(".filter");
    if (hadFocus) { f.focus(); f.setSelectionRange(caret, caret); }
  }
  views.party.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.invite) {
      sentInvites.set(b.dataset.invite.toLowerCase(), Date.now());
      send("invite", { to: b.dataset.invite });
      b.classList.add("sent");
      b.textContent = "Invited ✓";
    } else if (b.dataset.accept) {
      send("accept", { partyId: b.dataset.accept });
      needsUnlock = false;
      tryPlay(true);
    } else if (b.dataset.decline) {
      send("decline", { partyId: b.dataset.decline });
    } else if (b.dataset.kick) {
      send("kick", { name: b.dataset.kick });
    }
  });

  function renderQueue() {
    const v = views.queue;
    const p = party();
    if (!p || !p.queue.length) {
      v.innerHTML = `<div class="empty"><div class="ei">${ICON.queue}</div>The queue is empty.<br>Find songs in <b>Search</b> and press <b>+</b> to add them.</div>`;
      return;
    }
    const row = (t, i, cls) => `
      <div class="row ${cls}" style="--i:${Math.min(i, 16)}" data-uid="${esc(t.uid)}">
        <div class="th">${t.cover ? `<img loading="lazy" src="${esc(t.cover)}" alt="">` : ""}${cls === "cur" ? "" : `<button class="hov" data-jump="${esc(t.uid)}" title="Play this now">${ICON.play}</button>`}</div>
        <div class="tx"><b>${esc(t.title)}</b><span>${esc(t.artist)}${t.by ? " · added by " + esc(t.by) : ""}</span></div>
        ${cls === "cur" ? `<div class="eq${!p.paused && audioReady && !rebuffering && !audio.paused ? " on" : ""}"><i></i><i></i><i></i><i></i></div>` : `<div class="act"><button class="rm" data-remove="${esc(t.uid)}" title="Remove">${ICON.close}</button></div>`}
        <div class="d">${fmt(t.dur)}</div>
      </div>`;
    let html = "";
    const cur = current();
    if (cur) html += `<div class="sec">Now playing</div>` + row(cur, 0, "cur");
    const next = p.queue.slice(p.index + 1);
    html += `<div class="sec">Next up · ${next.length}</div>`;
    html += next.length ? next.map((t, i) => row(t, i + 1, "")).join("") : `<div class="empty" style="padding:12px">Nothing queued. When the queue ends, similar songs play automatically.</div>`;
    const past = p.queue.slice(Math.max(0, p.index - 10), Math.max(0, Math.min(p.index, p.queue.length)));
    if (past.length) html += `<div class="sec">Recently played</div>` + past.reverse().map((t, i) => row(t, i + next.length + 2, "past")).join("");
    v.innerHTML = html;
  }
  views.queue.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.jump) send("jump", { uid: b.dataset.jump });
    if (b.dataset.remove) {
      const row = b.closest(".row");
      row.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(30px)" }], { duration: 220, fill: "forwards" });
      setTimeout(() => send("remove", { uid: b.dataset.remove }), 180);
    }
  });

  function renderTab() {
    if (tab === "party") renderParty();
    else if (tab === "queue") renderQueue();
  }

  function renderMini() {
    const t = current();
    const p = party();
    const show = !isOpen && !!t;
    ui.mini.classList.toggle("on", show);
    if (!t) return;
    const img = ui.mini.querySelector("img");
    if (img.getAttribute("src") !== (t.cover || "")) img.src = t.cover || "";
    ui.mini.querySelector("b").textContent = t.title;
    ui.mini.querySelector("span").textContent = t.artist + (p.members.length > 1 ? ` · ${p.members.length} listening` : "");
    const on = !p.paused && audioReady && !audio.paused && audio.readyState >= 3;
    ui.mini.classList.toggle("playing", on);
    ui.mini.querySelector(".eq").classList.toggle("on", on);
  }

  function render() {
    renderHero();
    renderMini();
    if (isOpen) renderTab();
  }

  function trackDuration() {
    const t = current();
    if (audioReady && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
    return t ? t.dur : 0;
  }

  function frame() {
    requestAnimationFrame(frame);
    updateLyrics();
    if (!isOpen) return;
    const t = current();
    const dur = trackDuration();
    let pos = 0;
    if (t && audioReady) pos = playbackPosition();
    const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
    ui.fill.style.width = pct + "%";
    ui.knob.style.left = pct + "%";
    ui.t0.textContent = fmt(Math.min(pos, dur || pos));
    ui.t1.textContent = fmt(dur);
  }
  requestAnimationFrame(frame);

  // ---------- playback ----------
  function stopAudio() {
    loadedUid = "";
    audioReady = false;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    lastAudioTime = 0;
    lastAudioAdvance = 0;
    displayTime = 0;
    resumePosition = null;
    rebuffering = false;
    lastBufferEnd = 0;
    lastBufferAdvance = 0;
    lastSyncSeek = 0;
    audio.playbackRate = 1;
    lyrics = [];
    lyricUid = "";
    ui.lyric.textContent = "";
    ui.miniLyric.textContent = "";
  }

  function failTrack(t) {
    if (failedUid === t.uid) return;
    failedUid = t.uid;
    toast("No matching audio source was available. Trying the next song.");
    send("failed", { uid: t.uid });
  }

  function loadCandidate() {
    const t = current();
    if (!t || !t.cands) return;
    rebuffering = true;
    lastBufferEnd = 0;
    lastBufferAdvance = Date.now();
    audio.playbackRate = 1;
    if (candIndex >= t.cands.length) {
      failTrack(t);
      return;
    }
    lastAudioAdvance = Date.now();
    lastAudioTime = 0;
    audio.src = "/api/mstream?u=" + encodeURIComponent(t.cands[candIndex]) + "&v=2";
  }

  function recoverAudio() {
    const t = current();
    if (!t || !t.cands || t.uid !== loadedUid || party().paused || needsUnlock) return;
    if (Date.now() - recoveryAt < 8000) return;
    recoveryAt = Date.now();
    resumePosition = playbackPosition();
    recoveryCount++;
    if (recoveryCount > 2) {
      candIndex++;
      recoveryCount = 0;
    }
    audioReady = false;
    console.warn("Listening party stream stalled; reconnecting", { uid: t.uid, candidate: candIndex });
    loadCandidate();
    render();
  }

  audio.addEventListener("loadedmetadata", () => {
    const t = current();
    if (!t || t.uid !== loadedUid) return;
    const d = audio.duration;
    const tolerance = Math.max(10, t.dur * 0.1);
    if (!t.dur || !Number.isFinite(d) || Math.abs(d - t.dur) > tolerance) {
      candIndex++;
      loadCandidate();
      return;
    }
    audioReady = true;
    lastAudioAdvance = Date.now();
    if (resumePosition !== null) {
      const position = resumePosition;
      resumePosition = null;
      try { audio.currentTime = Math.max(0, position - 0.25); }
      catch (error) { console.warn("Listening party resume seek failed:", error); }
      lastSyncSeek = Date.now();
    }
    sync(false);
    render();
  });
  audio.addEventListener("error", () => {
    const t = current();
    if (!t || t.uid !== loadedUid || !audio.getAttribute("src")) return;
    audioReady = false;
    candIndex++;
    loadCandidate();
  });
  audio.addEventListener("ended", () => {
    const t = current();
    if (t && t.uid === loadedUid) send("ended", { uid: t.uid });
  });
  ["playing", "pause", "waiting", "stalled"].forEach((type) => audio.addEventListener(type, () => {
    if (type === "playing") {
      lastAudioAdvance = Date.now();
      rebuffering = false;
    } else if ((type === "waiting" || (type === "stalled" && audio.readyState < 3))
            && audioReady && party() && !party().paused) {
      rebuffering = true;
      audio.playbackRate = 1;
      audio.pause();
    }
    renderHero();
    renderMini();
  }));
  ["progress", "canplay", "seeked"].forEach((type) => audio.addEventListener(type, () => {
    noteBufferProgress();
    if (rebuffering) sync(false);
  }));

  function bufferedAhead(position) {
    for (let i = 0; i < audio.buffered.length; i++) {
      if (audio.buffered.start(i) <= position && audio.buffered.end(i) >= position) {
        return audio.buffered.end(i) - position;
      }
    }
    return 0;
  }

  function hasBufferReserve(position) {
    const remaining = Number.isFinite(audio.duration) ? Math.max(0, audio.duration - position) : Infinity;
    return bufferedAhead(position) + 0.05 >= Math.min(8, remaining);
  }

  function noteBufferProgress() {
    let end = 0;
    for (let i = 0; i < audio.buffered.length; i++) end = Math.max(end, audio.buffered.end(i));
    if (end > lastBufferEnd + 0.25) {
      lastBufferEnd = end;
      lastBufferAdvance = Date.now();
    }
  }

  function tryPlay(fromGesture) {
    if (!audioReady || audio.seeking || audio.paused === false || (needsUnlock && !fromGesture)) return;
    const p = party();
    if (!p || p.paused || expectedPos() < 0) return;
    if (!hasBufferReserve(audio.currentTime)) {
      rebuffering = true;
      renderHero();
      renderMini();
      return;
    }
    rebuffering = false;
    audio.play().then(() => {
      needsUnlock = false;
      renderHero();
    }).catch((error) => {
      if (error.name === "NotAllowedError") {
        needsUnlock = true;
        if (party()?.global) toast("Click anywhere in the game to hear the server DJ.");
        renderHero();
      } else if (error.name !== "AbortError") {
        console.warn("Listening party playback failed:", error);
        recoverAudio();
      }
    });
  }

  function sync(hard) {
    const p = party();
    const t = current();
    if (!p || !t) {
      if (loadedUid) stopAudio();
      return;
    }
    if (t.uid !== loadedUid) {
      stopAudio();
      if (!t.cands) return;
      resumePosition = restorePosition;
      restorePosition = null;
      loadedUid = t.uid;
      failedUid = "";
      recoveryCount = 0;
      recoveryAt = 0;
      candIndex = 0;
      loadCandidate();
      loadLyrics(t);
      return;
    }
    if (!audioReady) return;
    applyVolume();
    const target = expectedPos();
    if (p.paused) {
      if (!audio.paused) audio.pause();
      audio.playbackRate = 1;
      rebuffering = false;
      if (Math.abs(audio.currentTime - target) > 0.6) audio.currentTime = Math.max(0, target);
      return;
    }
    if (target < 0) {
      if (!audio.paused) audio.pause();
      audio.currentTime = 0;
      return;
    }
    if (Number.isFinite(audio.duration) && target >= audio.duration - 0.3) {
      if (!audio.paused && !audio.ended) return;
      send("ended", { uid: t.uid });
      return;
    }
    const drift = target - audio.currentTime;
    audio.playbackRate = 1;
    // Manual seeks are immediate; routine clock corrections must not chase the download edge.
    if ((hard && Math.abs(drift) > 0.25) || (!rebuffering && !audio.seeking && audio.readyState >= 3
            && Math.abs(drift) > 10 && hasBufferReserve(target) && Date.now() - lastSyncSeek >= 15000)) {
      audio.pause();
      rebuffering = true;
      lastSyncSeek = Date.now();
      try { audio.currentTime = Math.max(0, target); }
      catch (error) { console.warn("Listening party seek failed:", error); }
    } else if (!rebuffering && !audio.seeking && audio.readyState >= 3
            && hasBufferReserve(audio.currentTime) && Math.abs(drift) >= 0.25) {
      audio.playbackRate = Math.max(0.96, Math.min(1.04, 1 + drift * 0.02));
    }
    if (audio.paused) tryPlay();
  }
  setInterval(() => {
    sync(false);
    noteBufferProgress();
    const t = current();
    if (!t || !t.cands || party().paused || needsUnlock || failedUid === t.uid) return;
    if (!audio.seeking && audio.readyState >= 3 && !audio.paused && audio.currentTime > lastAudioTime + 0.05) {
      lastAudioTime = audio.currentTime;
      lastAudioAdvance = Date.now();
    } else if (lastAudioAdvance && Date.now() - Math.max(lastAudioAdvance, lastBufferAdvance) >= 12000) {
      recoverAudio();
    }
  }, 1000);

  // Line-synced lyrics for the same recording; no invented word timings.
  let lyrics = [];
  let lyricUid = "";
  function parseListenLrc(text) {
    const lines = [];
    for (const line of String(text || "").split(/\r?\n/)) {
      const times = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      const s = line.replace(/\[[^\]]*\]/g, "").trim();
      for (const time of times) lines.push({ t: Number(time[1]) * 60 + Number(time[2]), s });
    }
    return lines.sort((a, b) => a.t - b.t);
  }
  async function loadLyrics(t) {
    lyricUid = t.uid;
    lyrics = [];
    ui.lyric.textContent = "Loading lyrics...";
    ui.miniLyric.textContent = "";
    const params = new URLSearchParams({ track_name: t.title, artist_name: t.artist });
    if (t.album) params.set("album_name", t.album);
    if (t.dur) params.set("duration", Math.round(t.dur));
    try {
      const response = await fetch("/api/mapi?u=" + encodeURIComponent("https://lrclib.net/api/get?" + params), { signal: AbortSignal.timeout(6000) });
      if (response.status !== 404 && !response.ok) throw new Error("Lyrics HTTP " + response.status);
      const data = response.status === 404 ? null : await response.json();
      if (lyricUid !== t.uid) return;
      if (data && norm(data.trackName) === norm(t.title) && norm(data.artistName) === norm(t.artist)
          && (!t.dur || Math.abs(data.duration - t.dur) <= 4)) {
        lyrics = parseListenLrc(data.syncedLyrics);
        ui.lyric.textContent = data.instrumental ? "Instrumental" : lyrics.length ? "" : "Synced lyrics unavailable";
      } else {
        ui.lyric.textContent = "Synced lyrics unavailable";
      }
    } catch (error) {
      console.warn("Listening party lyrics lookup failed:", error);
      if (lyricUid === t.uid) ui.lyric.textContent = "Lyrics couldn't be loaded";
    }
  }
  function updateLyrics() {
    if (!lyrics.length || !audioReady) return;
    let line = "";
    for (const entry of lyrics) {
      if (entry.t > playbackPosition()) break;
      line = entry.s;
    }
    if (ui.lyric.textContent !== line) ui.lyric.textContent = line;
    if (ui.miniLyric.textContent !== line) ui.miniLyric.textContent = line;
  }
  function playbackPosition() {
    if (!rebuffering && !audio.seeking && audio.readyState >= 3) displayTime = audio.currentTime;
    return displayTime;
  }

  // Autoplay like Spotify: after the songs you picked, play that artist's most popular songs,
  // then songs from related artists (Deezer's "fans also like"), then keep widening from there.
  let fillBusy = false;
  const topCache = new Map();
  const artistTop = (id) => {
    if (!topCache.has(id)) topCache.set(id, dz("artist/" + id + "/top?limit=20").then((d) => (d.data || []).map(mapTrack).filter(Boolean)).catch(() => { topCache.delete(id); return []; }));
    return topCache.get(id);
  };
  async function artistIdFor(t) {
    if (t.artistId) return t.artistId;
    const d = await dz("search/artist?q=" + encodeURIComponent(t.artist) + "&limit=1");
    return d.data && d.data[0] ? String(d.data[0].id) : "";
  }
  async function buildRadio(seed, queue) {
    const played = new Set(queue.slice(-60).map((t) => baseTitle(t.title) + "|" + norm(t.artist)));
    const titles = new Set(queue.slice(-60).map((t) => baseTitle(t.title)));
    const allowVariant = VARIANT.test(seed.title);
    const ok = (t) => {
      if (!t || !t.dur || t.dur < 60) return false;
      const k = baseTitle(t.title) + "|" + norm(t.artist);
      if (played.has(k) || titles.has(baseTitle(t.title))) return false;
      if (!allowVariant && (VARIANT.test(t.title) || VARIANT.test(t.album))) return false;
      return true;
    };
    const take = (t) => { played.add(baseTitle(t.title) + "|" + norm(t.artist)); titles.add(baseTitle(t.title)); return t; };
    const seedId = await artistIdFor(seed);
    if (!seedId) return [];
    const after = queue.slice(queue.findIndex((t) => t.uid === seed.uid) + 1).filter((t) => t.by === "Radio");
    const fromSeed = after.filter((t) => String(t.artistId) === String(seedId)).length;
    const out = [];
    // 1) the seed artist's popular songs, in popularity order
    if (fromSeed < 5) {
      for (const t of await artistTop(seedId)) {
        if (out.length >= 5 - fromSeed) break;
        if (ok(t)) out.push(take(t));
      }
    }
    // 2) related artists' popular songs, interleaved; go further down the list the longer the radio runs
    let related = [];
    try { related = ((await dz("artist/" + seedId + "/related?limit=25")).data || []).filter((a) => a && a.id); } catch {}
    const usedArtists = new Set(after.map((t) => String(t.artistId)));
    const fresh = related.filter((a) => !usedArtists.has(String(a.id)));
    const pool = (fresh.length >= 4 ? fresh : related).slice(0, 8);
    const lists = await Promise.all(pool.map((a) => artistTop(a.id)));
    for (let round = 0; round < 3 && out.length < 10; round++) {
      for (const list of lists) {
        const t = list.filter(ok)[0];
        if (t) out.push(take(t));
        if (out.length >= 10) break;
      }
    }
    // occasionally come back to the seed artist like Spotify does
    if (fromSeed >= 5 && out.length >= 4) {
      const more = (await artistTop(seedId)).filter(ok)[0];
      if (more) out.splice(3, 0, take(more));
    }
    if (out.length < 3) {
      try { (await dz("chart/0/tracks?limit=30")).data.map(mapTrack).filter(ok).slice(0, 10 - out.length).forEach((t) => out.push(take(t))); } catch {}
    }
    return out;
  }
  function maybeFill() {
    const p = party();
    if (!p || p.global || !p.queue.length || fillBusy) return;
    if (p.index < p.queue.length - 1) return;
    const me = String(state.me).toLowerCase();
    const filler = p.members.find((m) => m.host && m.online) || p.members.find((m) => m.online);
    if (!filler || filler.name.toLowerCase() !== me) return;
    const seed = [...p.queue].reverse().find((t) => t.by !== "Radio") || p.queue[p.queue.length - 1];
    const key = seed.uid + ":" + p.queue.length;
    if (fillFor === key) return;
    fillFor = key;
    fillBusy = true;
    buildRadio(seed, p.queue)
      .then((list) => { if (list.length) send("fill", { tracks: list.slice(0, 12), seed: seed.by !== "Radio" ? seed.uid : "" }); })
      .catch(() => { fillFor = ""; })
      .finally(() => { fillBusy = false; });
  }

  // ---------- messages ----------
  window.addEventListener("xylora-listen", (event) => {
    const msg = event.detail || {};
    if (msg.op === "state") {
      const prevParty = party();
      const prevTrack = current();
      const prevPosition = expectedPos();
      clockOffset = Number(msg.now) - Date.now();
      stateAt = Number(msg.now);
      state = msg;
      if (msg.globalStopped) {
        djMode = false;
        toast("Server-wide music ended. Your previous listening party has resumed.");
      }
      const p = party();
      if (msg.globalStopped && current() && p) restorePosition = Math.max(0, p.pos);
      if (p?.global && !prevParty?.global) {
        toast("The server DJ is live. Your current song will resume afterward.");
      }
      if (!prevParty && p && state.me && p.host.toLowerCase() !== String(state.me).toLowerCase()) {
        toast(`You joined ${p.host}'s listening party`);
      }
      if (!p && loadedUid) stopAudio();
      for (const inv of msg.invites || []) {
        const k = inv.partyId + ":" + inv.from;
        if (!shownInvites.has(k)) {
          shownInvites.add(k);
          if (!msg.open) inviteToast(inv);
        }
      }
      if (msg.open) {
        if ((msg.invites || []).length && !p) setTab("party");
        open();
      }
      const seekChanged = p && prevParty && p.id === prevParty.id && current()?.uid === prevTrack?.uid
        && Math.abs(expectedPos() - prevPosition) > 1.5;
      sync(seekChanged);
      render();
      maybeFill();
    } else if (msg.op === "dj") {
      djMode = true;
      open();
      setTab("search");
      toast("Choose a song to play for everyone. Use /listen all stop to restore their music.");
    } else if (msg.op === "dj-stop") {
      djMode = false;
      render();
    } else if (msg.op === "toast" && msg.text) {
      toast(String(msg.text).slice(0, 200));
    }
  });
  function hello() {
    const socket = window.__xyloraGameSocket;
    if (socket && socket.readyState === 1) socket.send(JSON.stringify({ type: "xylora-listen", op: "hello" }));
  }
  window.addEventListener("xylora-listen-ready", () => setTimeout(hello, 1500));
  window.addEventListener("xylora-listen-off", () => {
    stopAudio();
    djMode = false;
    state = null;
    close();
    render();
  });

  new MutationObserver(() => fillHeads(root)).observe(root, { childList: true, subtree: true });
  fillHeads(root);
  setTab("search");
  render();
})();
