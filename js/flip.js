(function(){
var stage=document.getElementById('stage'),s=document.getElementById('screen');
var busy=false;
function rnd(){if(window.crypto&&crypto.getRandomValues){var a=new Uint8Array(1);crypto.getRandomValues(a);return a[0]&1;}return Math.random()<.5?1:0;}
function show(side){s.className='screen '+side+(busy?' spinning':'');s.setAttribute('aria-label',side=='bull'?'Bull':'Bear');}
function half(ms,deg){return new Promise(function(r){s.style.transition='transform '+ms+'ms linear';s.style.transform='rotateY('+deg+'deg)';setTimeout(r,ms);});}
function flip(){
 if(busy)return;busy=true;document.body.classList.remove('landed');s.classList.add('spinning');
 var end=rnd()?'bear':'bull',n=9+Math.floor(Math.random()*3);
 var side=Math.random()<.5?'bull':'bear';
 // make final face = end: parity of n
 if(((n%2==1)?side:(side=='bull'?'bear':'bull'))!==end)side=side=='bull'?'bear':'bull';
 var i=0;
 (function step(){
  var ms=70+Math.pow(i/n,2)*380;
  half(ms,90).then(function(){
   if(i==0)show(side);else show(side=side=='bull'?'bear':'bull');
   s.style.transition='none';s.style.transform='rotateY(-90deg)';void s.offsetWidth;
   return half(ms,0);
  }).then(function(){
   i++;if(i<n)step();else{busy=false;s.classList.remove('spinning');document.body.classList.add('landed');if(navigator.vibrate)navigator.vibrate(40);}
  });
 })();
}
stage.addEventListener('click',flip);
var rb=document.getElementById('reset');rb.addEventListener('click',function(e){e.stopPropagation();if(busy)return;document.body.classList.remove('landed');s.style.transition='none';s.style.transform='';s.className='screen home';s.removeAttribute('aria-label');});
stage.addEventListener('keydown',function(e){if(e.key==' '||e.key=='Enter'){e.preventDefault();flip();}});
})();
