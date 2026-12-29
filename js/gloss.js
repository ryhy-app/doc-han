// Nghĩa ngắn viết tay cho các từ rất thông dụng mà nghĩa đầu tiên trong từ điển dễ gây hiểu lầm.
const RAW = `的=của; trợ từ nối định ngữ|了=rồi; đã (trợ từ)|着=đang (trợ từ sau động từ)|得=trợ từ nối động từ với mức độ, kết quả|地=trợ từ nối trạng ngữ với động từ
过=từng, đã từng; qua|吧=nhé; đi; chứ|吗=không? (trợ từ hỏi)|呢=còn… thì sao?; nhỉ|啊=à; a (trợ từ cảm thán)|是=là|在=ở; đang|有=có|不=không|没=chưa; không|很=rất
他=anh ấy; ông ấy|她=cô ấy; bà ấy|它=nó|我=tôi; mình|你=bạn|您=ngài; ông, bà (kính trọng)|们=hậu tố số nhiều|这=này; đây|那=kia; đó; vậy thì|哪=nào|谁=ai
个=cái; người (lượng từ chung)|一=một|两=hai (đi với lượng từ)|几=mấy; vài|点=giờ; một chút; gọi món|位=vị (lượng từ chỉ người, lịch sự)|张=tờ; chiếc (lượng từ vật phẳng)|条=con; cái (lượng từ vật dài)
只=chỉ|种=loại; kiểu|次=lần|家=nhà; gia đình|天=ngày; trời|年=năm|月=tháng; mặt trăng|号=số; ngày (trong tháng)|人=người|里=trong; bên trong|上=trên; lên|下=dưới; xuống
要=muốn; cần; sắp|会=biết (làm gì); sẽ|能=có thể|想=nghĩ; muốn; nhớ|得到=đạt được; nhận được|给=cho; đưa cho|对=đúng; đối với|跟=với; cùng; đi theo|和=và; với|把=đem, lấy (đưa tân ngữ lên trước)
被=bị; được|从=từ|到=đến|比=so với; hơn|让=để cho; khiến|向=về phía; hướng tới|为=vì; cho|用=dùng|以=bằng; để|也=cũng|都=đều; tất cả|还=vẫn; còn|就=thì; liền; ngay|才=mới; vừa mới|又=lại; vừa… vừa…|再=lại; nữa; rồi hãy|太=quá; lắm
最=nhất|更=càng; hơn nữa|别=đừng; khác|行=được; ổn|好=tốt; được|大=to; lớn|小=nhỏ; bé|多=nhiều|少=ít|长=dài|来=đến; tới|去=đi|走=đi bộ; rời đi|看=nhìn; xem; đọc|听=nghe|说=nói|问=hỏi|吃=ăn|喝=uống|坐=ngồi; đi (xe)|带=mang theo; dẫn
打=đánh; gọi (điện); chơi|做=làm|开=mở; lái (xe)|找=tìm|买=mua|卖=bán|忘=quên|店=cửa hàng; tiệm|面=mì; mặt|菜=món ăn; rau|饭=cơm; bữa ăn|话=lời nói|事=việc; chuyện|东西=đồ vật; thứ|钱=tiền|车=xe|书=sách|字=chữ|起=dậy; bắt đầu từ|推=đẩy
另=khác; ngoài ra|常=thường|姓=họ; mang họ|陪=đi cùng; ở bên|难过=buồn|心里=trong lòng|过去=quá khứ; đi qua|身体=cơ thể; sức khỏe|家人=người nhà|主意=ý tưởng; chủ ý|特别=đặc biệt; rất|看书=đọc sách|他们=họ; các anh ấy|她们=họ; các cô ấy|自己=bản thân; tự mình
觉得=cảm thấy; cho rằng|知道=biết|告诉=nói cho biết; bảo|妻子=vợ|时候=lúc; khi|时间=thời gian|现在=bây giờ|因为=bởi vì|所以=cho nên|但是=nhưng|可是=nhưng|如果=nếu|虽然=tuy; mặc dù|已经=đã… rồi|一起=cùng nhau|一样=giống nhau|怎么=thế nào; sao|这里=ở đây|那里=ở đó|起来=đứng dậy; bắt đầu (bổ ngữ)
面馆=quán mì|趁热=tranh thủ lúc còn nóng`;
export const GLOSS = new Map(RAW.split(/[|\n]/).map(x => x.split('=')));
