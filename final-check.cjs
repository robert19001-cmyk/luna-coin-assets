// Final verification: check mint account + token balance on publicnode RPC
const{Connection,LAMPORTS_PER_SOL}=require('@solana/web3.js');
const{getAssociatedTokenAddressSync,PublicKey}=require('@solana/spl-token');

(async()=>{
  const fs=require('fs'),os=require('os');
  const wf=JSON.parse(fs.readFileSync(os.homedir()+'/Fabryka/makefun/wallet.json','utf8'));
  let sec;
  if(Array.isArray(wf))sec=Buffer.from(wf);else{
    const b=wf.agent_secretKeyB64||wf.secretKey;
    sec=Buffer.from(b,'base64').slice(0,64);
  }
  const kp=Keypair.fromSecretKey(new Uint8Array(sec));
  
  // Use the same publicnode that worked for step 1 & 2!
  const conn=new Connection('https://solana.publicnode.com','confirmed');
  
  console.log('\\n=== FINAL VERIFICATION ===');
  
  // Get all recent transactions to find our mint
  const sigs=await conn.getSignaturesForAddress(kp.publicKey,{limit:10});
  console.log(`\\nfound ${sigs.length} recent txs`);
  
  for(const s of sigs.slice(0,3)){
    try{
      const info=await conn.getTransaction(s.signature,{full:true,maxSupportedTransactionVersion:0});
      if(info?.meta?.postAccounts){
        // Find any token accounts created
        const tokens=info.meta.postTokens.filter(t=>t.owner==='Cbjy3s9dhaC1tv4r8mZbmLdxfqWNZj22gyua8YFgpXTC');
        if(tokens.length){
          console.log(`\\ntx ${s.signature.slice(0,20)}... → ${tokens.length} token(s):`);
          for(const t of tokens){
            console.log('  mint:',t.mint.slice(0,16)+'...');
            console.log('  balance:',t.amount||'0');
            
            const ta=getAssociatedTokenAddressSync(new PublicKey(t.mint),kp.publicKey);
            const bal=await conn.getTokenAccountBalance(ta).catch(()=>null);
            if(bal)console.log('  uiAmount:',bal.value.uiAmountString,'decimals:',bal.value.decimals);
          }
          break;
        }
      }
    }catch{}
  }
  
  // Also just directly check what we know from luna-final.log output
  const KNOWN_MINT='6jyhnh1Wna9svugcmMB5sg2UJVWuYTHZPa7GyJRodu22';
  const KNOWN_OWNER='Cbjy3s9dhaC1tv4r8mZbmLdxfqWNZj22gyua8YFgpXTC';
  
  console.log('\\n--- known mint from previous run ---');
  const accInfo=await conn.getAccountInfo(KNOWN_MINT);
  if(accInfo){
    console.log('mint exists ✅ owner:',accInfo.owner.toString().slice(0,16));
    
    const ataBal=await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(new PublicKey(KNOWN_MINT),new PublicKey(KNOWN_OWNER))).catch(()=>null);
    if(ataBal){
      console.log('\\n💰 BALANCE:',ataBal.value.uiAmountString,'LUNA');
      console.log('   decimals:',ataBal.value.decimals);
      console.log('   raw amount:',ataBal.value.amount);
    }
  }else{
    console.log('no account at',KNOWN_MINT,'❌ (maybe it was overwritten by next mint?)');
  }
})();