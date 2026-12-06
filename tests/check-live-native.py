"""Optional live smoke check: synthetic examples only, using the app's public proxy."""
import json,urllib.request,urllib.error,time
from pathlib import Path
root=Path(__file__).resolve().parent.parent
policy=(root/'NATIVE_SPEAKERS.md').read_text()+'\nTask: converse as Pan Tutor, a Polish language discussion partner. Use at most 120 words unless the user asks for depth; finish the answer within the token budget. In native mode bold is ordinary emphasis, not a pronunciation cue.'
cases=[('teacher-discussion','Cześć. Jestem nauczycielką języka polskiego. Jak odróżniać błąd od celowej stylizacji? Bez korekty mojej wiadomości.'),('regional-variation','Czy „idę na pole” jest niepoprawne w całej Polsce? Wyjaśnij krótko różnicę między regionalizmem a błędem.'),('requested-correction','Sprawdź pisownię tego zdania: „Włanczam komputer.” Podaj krótko poprawkę i uzasadnienie.')]
results=[]
for name,text in cases:
 body={'model':'deepseek-chat','messages':[{'role':'system','content':policy},{'role':'user','content':text}],'temperature':0.2,'max_tokens':700}
 req=urllib.request.Request('https://flat-waterfall-436c.josephsanjari1996.workers.dev',data=json.dumps(body).encode(),headers={'Content-Type':'application/json','Origin':'https://josephsjr96.github.io','User-Agent':'Mozilla/5.0'})
 try:
  with urllib.request.urlopen(req,timeout=45) as response:data=json.load(response)
  choice=data['choices'][0];answer=choice['message']['content'];results.append({'case':name,'question':text,'answer':answer,'finishReason':choice.get('finish_reason'),'status':'response received'});print(name+': '+answer,flush=True)
 except urllib.error.HTTPError as e:
  detail=e.read(1500).decode(errors='replace');results.append({'case':name,'status':'unavailable','error':str(e),'detail':detail});print('Live check unavailable: '+str(e)+' '+detail,flush=True);break
 except Exception as e:
  results.append({'case':name,'status':'unavailable','error':str(e)});print('Live check unavailable: '+str(e),flush=True);break
(root/'tests/live-native-results.json').write_text(json.dumps({'scope':'Synthetic Polish examples; human linguistic review required. No claim of guaranteed native accuracy.','results':results},ensure_ascii=False,indent=2))
