import json,time,base64
from playwright.sync_api import sync_playwright
enc=lambda v:base64.urlsafe_b64encode(json.dumps(v).encode()).decode().rstrip('=')
token=enc({'alg':'none'})+'.'+enc({'exp':int(time.time())+3600})+'.synthetic'
transfer={'version':1,'token':token,'capturedAt':int(time.time()*1000),'expiresAt':int(time.time()*1000)+3600000}
start=time.strftime('%Y-%m-%dT00:00:00Z',time.gmtime(time.time()-86400));end=time.strftime('%Y-%m-%dT00:00:00Z',time.gmtime(time.time()+86400*2))
patient={'id':'patient','name':'ДЕМО пациент','weightKg':4,'species':'Кошка','card':{'id':'record','status':'ACTIVE','treatment':{'start':start,'sheets':[{'id':'sheet','start':start,'end':end,'locked':False}]}}}
api='https://backend.clevervet.tech/api/'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox'])
 for width in [375,430]:
  c=b.new_context(viewport={'width':width,'height':844},is_mobile=True,has_touch=True,timezone_id='Europe/Moscow');c.add_init_script("window.addEventListener('clevervet-mobile:test3-stay-ready:v1',()=>window.dispatchEvent(new CustomEvent('clevervet-mobile:test3-stay-token:v1',{detail:%s})),{once:true});"%json.dumps(transfer))
  page=c.new_page();page.set_default_timeout(8000)
  chains=[{'id':'chain','name':'Кормление учебное','type':'NURSING','elements':[{'id':'revision','color':'yellow','dates':{},'results':[],'creationDate':start}]}]
  def route(r):
   if not r.request.url.startswith(api): return r.continue_()
   path=r.request.url[len(api):];method=r.request.method
   if method=='GET':
    if path=='branches': data=[{'id':'b','name':'ИВЦ Запад','workShiftStart':'08:00','departments':[{'id':'d','name':'Хирургический стационар'}]}]
    elif path=='branches/b/departments/d/patients':data=[patient]
    elif path=='medical-records/record/prescription-chains':data=chains
    elif path=='patients/patient/personal-belongings':data=[]
    else: raise Exception(path)
    return r.fulfill(status=200,json=data)
   if method=='DELETE': chains[:]=[x for x in chains if x['id']!=path.split('/')[-1]];return r.fulfill(status=200,json={})
   if method=='POST':
    data=r.request.post_data_json;chains.append({k:v for k,v in data.items() if k!='prescription'}|{'elements':[data['prescription']]});return r.fulfill(status=200,json={})
   raise Exception(method+' '+path)
  page.route('**/*',route);page.goto('http://127.0.0.1:4187/',wait_until='networkidle');page.get_by_role('button',name='Пациенты',exact=True).click();page.locator('.patient-card').first.click();page.get_by_role('button',name='Сетка',exact=True).click()
  page.locator('.name-cell').filter(has_text='Кормление учебное').click(); page.get_by_text('Действия с назначением',exact=True).click(); page.get_by_role('button',name='Активировать',exact=True).click();d=page.locator('dialog[open]'); d.wait_for(); assert d.get_by_text('Активировать Кормление учебное',exact=True).is_visible();assert d.evaluate('(e)=>e.scrollWidth<=e.clientWidth+1');page.screenshot(path=f'/tmp/test3-activation-{width}.png')
  page.get_by_label('Расписание',exact=True).select_option('periodic');page.get_by_label('Интервал, часов',exact=True).fill('4');page.get_by_role('button',name='Применить',exact=True).click();page.get_by_role('button',name='Подтвердить',exact=True).click();d.wait_for(state='detached');assert len(chains)==1 and chains[0]['elements'][0]['dates']['periodicity']==4
  print(width,'activation passed');c.close()
 b.close()
